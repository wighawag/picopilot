import {execFileSync} from 'node:child_process';
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	mkdirSync,
	rmSync,
	utimesSync,
	writeFileSync,
} from 'node:fs';
import {homedir, tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {Cli} from 'incur';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import type {
	DriveOptions,
	Pico8Adapter,
	Pico8DriveResult,
} from '../engine/pico8/index.js';
import {
	BlockDecoder,
	parseReplay,
	pico8NotFound,
} from '../engine/pico8/index.js';
import {type Pico8AdapterFactory, registerPlaytest} from './playtest.js';

/**
 * `picopilot playtest` command wiring tests. Like `run`, they inject a STUB
 * adapter (never spawning the paid PICO-8 binary), so the CI-testable surface is
 * exercised: PICO-8 absent, the structured envelope, --seed threading, input
 * validation, shotDir isolation (never ~/Desktop), and the entry cart being
 * untouched. Live drive-and-capture is the manual/opt-in tier.
 */

const CART_TEXT =
	'pico-8 cartridge // http://www.pico-8.com\nversion 42\n__lua__\n' +
	'x=64\nfunction _update() if btnp(4) then x+=1 end end\n' +
	'function _draw() cls() circfill(x,64,4,8) end\n';

let dir: string;
let cartPath: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'picopilot-playtest-test-'));
	cartPath = join(dir, 'main.p8');
	writeFileSync(cartPath, CART_TEXT);
});

afterEach(() => {
	try {
		execFileSync('rm', ['-rf', dir]);
	} catch {
		// ignore
	}
});

/**
 * A stub {@link Pico8Adapter} standing in for the shell adapter. It never spawns
 * PICO-8 and RECORDS the {@link DriveOptions} it was handed, so a test can assert
 * the command chose an isolated shotDir + piped the encoded blocks.
 */
function stubAdapter(
	result: Pico8DriveResult,
	seen?: {options?: DriveOptions},
): Pico8Adapter {
	return {
		async export() {
			throw new Error('export not used');
		},
		async run() {
			throw new Error('run not used by playtest');
		},
		async record() {
			throw new Error('record not used by playtest');
		},
		async drive(options) {
			if (seen !== undefined) seen.options = options;
			return result;
		},
	};
}

function drove(exitReason: 'sentinel' | 'timeout' | 'exit'): Pico8DriveResult {
	return {
		ok: true,
		value: {
			screenshots: ['/tmp/play0.png', '/tmp/play1.png'],
			printh: '__PP_ACK_STEP__\n__PICOPILOT_DONE__\n',
			exitReason,
		},
	};
}

async function runPlaytest(
	factory: Pico8AdapterFactory,
	argv: string[] = ['playtest', 'run', cartPath, '--json'],
	env: Record<string, string | undefined> = {PATH: '/does/not/matter'},
) {
	const cli = Cli.create('picopilot', {version: '0.0.0'});
	registerPlaytest(cli, factory);
	let stdout = '';
	let exitCode = 0;
	await cli.serve(argv, {
		stdout(s) {
			stdout += s;
		},
		exit(code) {
			exitCode = code;
		},
		env,
	});
	return {stdout, exitCode};
}

describe('picopilot playtest: PICO-8 absent (the CI-testable boundary)', () => {
	it('returns structured pico8-not-found + nonzero exit (mirrors run, never a crash)', async () => {
		const {stdout, exitCode} = await runPlaytest(() =>
			stubAdapter(pico8NotFound()),
		);
		expect(exitCode).not.toBe(0);
		expect(stdout).toContain('set PICO8_PATH or install PICO-8');
		expect(stdout).toContain('pico8');
	});
});

describe('picopilot playtest: structured drive envelope', () => {
	it('reports screenshots + printh + exitReason + steps on a sentinel-ended run', async () => {
		const {stdout, exitCode} = await runPlaytest(() =>
			stubAdapter(drove('sentinel')),
		);
		expect(exitCode).toBe(0);
		const out = JSON.parse(stdout);
		expect(out.exitReason).toBe('sentinel');
		expect(out.screenshots).toHaveLength(2);
		expect(out.steps).toBeGreaterThan(0);
		expect(out.shotCount).toBeGreaterThan(0);
	});

	it('a backstop timeout CTAs toward verify/run', async () => {
		const {stdout, exitCode} = await runPlaytest(() =>
			stubAdapter(drove('timeout')),
		);
		expect(exitCode).toBe(0);
		const out = JSON.parse(stdout);
		expect(out.exitReason).toBe('timeout');
		expect(stdout.toLowerCase()).toContain('verify');
	});
});

describe('picopilot playtest: --input + --seed threading', () => {
	it('parses an explicit --input into the driven blocks (right-nudge present)', async () => {
		const seen: {options?: DriveOptions} = {};
		await runPlaytest(
			() => stubAdapter(drove('sentinel'), seen),
			[
				'playtest',
				'run',
				cartPath,
				'--input',
				'3:1',
				'--frames',
				'5',
				'--json',
			],
		);
		// The blocks piped to the cart decode to a script that presses Right (bit 1).
		const cmds = new BlockDecoder().push(seen.options!.blocks);
		const inputs = cmds.filter((c) => c.op === 'input');
		expect(inputs.some((c) => c.op === 'input' && c.held === 0b10)).toBe(true);
	});

	it('rejects a malformed --input with a structured error (no launch)', async () => {
		let launched = false;
		const {stdout, exitCode} = await runPlaytest(() => {
			launched = true;
			return stubAdapter(drove('sentinel'));
		}, ['playtest', 'run', cartPath, '--input', '3:9', '--json']);
		expect(exitCode).not.toBe(0);
		expect(stdout).toContain('playtest-input-invalid');
		expect(launched).toBe(false); // fails before the adapter is built
	});

	it('--seed sets seeded=true and injects srand into the driven cart', async () => {
		const seen: {options?: DriveOptions} = {};
		const {stdout} = await runPlaytest(
			() => stubAdapter(drove('sentinel'), seen),
			['playtest', 'run', cartPath, '--seed', '7', '--json'],
		);
		expect(JSON.parse(stdout).seeded).toBe(true);
		// The driven cart written for PICO-8 carries srand(7).
		const driven = readFileSync(seen.options!.cartPath, 'utf8');
		expect(driven).toContain('srand(7)');
	});

	it('no --seed => seeded false and no srand injected', async () => {
		const seen: {options?: DriveOptions} = {};
		const {stdout} = await runPlaytest(
			() => stubAdapter(drove('sentinel'), seen),
			['playtest', 'run', cartPath, '--json'],
		);
		expect(JSON.parse(stdout).seeded).toBe(false);
		expect(readFileSync(seen.options!.cartPath, 'utf8')).not.toContain(
			'srand(',
		);
	});
});

describe('picopilot playtest: shared-write discipline (never ~/Desktop, entry untouched)', () => {
	it('defaults to an isolated temp dir, not the real ~/Desktop', async () => {
		const seen: {options?: DriveOptions} = {};
		const {exitCode} = await runPlaytest(() =>
			stubAdapter(drove('sentinel'), seen),
		);
		expect(exitCode).toBe(0);
		const shotDir = seen.options?.shotDir ?? '';
		expect(shotDir.startsWith(tmpdir())).toBe(true);
		expect(shotDir).not.toContain(join(homedir(), 'Desktop'));
		expect(existsSync(shotDir)).toBe(true);
	});

	it('writes the throwaway driven cart into the temp dir, NOT next to the entry', async () => {
		const seen: {options?: DriveOptions} = {};
		await runPlaytest(() => stubAdapter(drove('sentinel'), seen));
		const drivenCart = seen.options?.cartPath ?? '';
		expect(drivenCart.startsWith(tmpdir())).toBe(true);
		expect(drivenCart).not.toBe(cartPath);
	});

	it('leaves the entry cart bytes BYTE-untouched across a playtest', async () => {
		await runPlaytest(
			() => stubAdapter(drove('sentinel')),
			['playtest', 'run', cartPath, '--seed', '1', '--json'],
		);
		expect(readFileSync(cartPath, 'utf8')).toBe(CART_TEXT);
	});

	it('leaves the real ~/Desktop BYTE-untouched across a playtest', async () => {
		const desktop = join(homedir(), 'Desktop');
		const snap = (): string[] =>
			existsSync(desktop) ? readdirSync(desktop).sort() : [];
		const before = snap();
		await runPlaytest(() => stubAdapter(drove('sentinel')));
		expect(snap()).toEqual(before);
	});
});

describe('picopilot playtest: cart-not-found (picopilot-side, distinct from pico8 absence)', () => {
	it('errors with a nonzero exit when the cart path does not exist', async () => {
		const {stdout, exitCode} = await runPlaytest(
			() => stubAdapter(drove('sentinel')),
			['playtest', 'run', join(dir, 'nope.p8'), '--json'],
		);
		expect(exitCode).not.toBe(0);
		expect(stdout).toContain('no cart at');
	});

	it('does NOT invoke the adapter when the cart is missing (fails fast)', async () => {
		let called = false;
		await runPlaytest(() => {
			called = true;
			return stubAdapter(drove('sentinel'));
		}, ['playtest', 'run', join(dir, 'missing.p8'), '--json']);
		expect(called).toBe(false);
	});
});

/**
 * The RESUMABLE session verbs' CI-safe surface (no daemon, no binary): a verb
 * against an id with no live daemon is a structured `playtest-session-not-found`;
 * a malformed id / buttons is a structured refusal before any socket work. The
 * live daemon round-trip is covered in `session-daemon.test.ts` (fake process)
 * and the manual/opt-in tier (real PICO-8).
 */
describe('picopilot playtest session verbs: structured boundaries (no daemon)', () => {
	it('step/input/shot/status on an unknown id -> playtest-session-not-found', async () => {
		for (const argv of [
			['playtest', 'step', 'ghost', '--json'],
			['playtest', 'input', 'ghost', 'right', '--json'],
			['playtest', 'shot', 'ghost', '--json'],
			['playtest', 'status', 'ghost', '--json'],
		]) {
			const {stdout, exitCode} = await runPlaytest(
				() => stubAdapter(drove('sentinel')),
				argv,
			);
			expect(exitCode).not.toBe(0);
			expect(stdout).toContain('playtest-session-not-found');
		}
	});

	it('stop on an unknown id is an idempotent no-op success (alive:false)', async () => {
		const {stdout, exitCode} = await runPlaytest(
			() => stubAdapter(drove('sentinel')),
			['playtest', 'stop', 'ghost', '--json'],
		);
		expect(exitCode).toBe(0);
		expect(JSON.parse(stdout).alive).toBe(false);
	});

	it('a malformed session id is a structured refusal', async () => {
		const {stdout, exitCode} = await runPlaytest(
			() => stubAdapter(drove('sentinel')),
			['playtest', 'step', '../escape', '--json'],
		);
		expect(exitCode).not.toBe(0);
		expect(stdout).toContain('playtest-session-id-invalid');
	});

	it('an unknown button on `input` is a structured refusal (before any socket)', async () => {
		const {stdout, exitCode} = await runPlaytest(
			() => stubAdapter(drove('sentinel')),
			['playtest', 'input', 'ghost', 'jump', '--json'],
		);
		expect(exitCode).not.toBe(0);
		expect(stdout).toContain('playtest-input-invalid');
	});

	it('start with an invalid id refuses before spawning anything', async () => {
		const {stdout, exitCode} = await runPlaytest(
			() => stubAdapter(drove('sentinel')),
			['playtest', 'start', cartPath, '--id', 'bad id', '--json'],
		);
		expect(exitCode).not.toBe(0);
		expect(stdout).toContain('playtest-session-id-invalid');
	});
});

describe('picopilot playtest run --record', () => {
	/** A stub that writes `shots` into the shot dir, as PICO-8 would. */
	function shooting(
		shots: string[],
		exitReason: 'sentinel' | 'timeout' = 'sentinel',
	): Pico8AdapterFactory {
		return () => ({
			...stubAdapter(drove(exitReason)),
			async drive(options) {
				for (const s of shots) writeFileSync(join(options.shotDir, s), 'png');
				return drove(exitReason);
			},
		});
	}

	const record = (...extra: string[]) => [
		'playtest',
		'run',
		cartPath,
		'--record',
		join(dir, 'rec'),
		...extra,
		'--json',
	];

	it('writes the run it played, with the shots kept beside it', async () => {
		const {stdout, exitCode} = await runPlaytest(
			shooting(['play0.png', 'play1.png', 'play2.png']),
			record('--input', '3:4, 5-9:1', '--seed', '7'),
		);
		expect(exitCode).toBe(0);
		const path = join(dir, 'rec', 'replay.json');
		expect(JSON.parse(stdout).replay).toBe(path);
		const replay = parseReplay(readFileSync(path, 'utf8'));
		expect(replay).toMatchObject({
			input: '3:o, 5-9:right',
			frames: 40,
			shotFrames: [12, 22, 34],
			seed: 7,
			result: {
				exitReason: 'sentinel',
				shots: [
					{frame: 12, file: 'shots/play0.png'},
					{frame: 22, file: 'shots/play1.png'},
					{frame: 34, file: 'shots/play2.png'},
				],
			},
		});
		expect(resolve(dirname(path), replay.cart.path)).toBe(cartPath);
	});

	it('writes out the generic input and only shot frames that were driven', async () => {
		await runPlaytest(shooting(['play0.png']), record('--frames', '20'));
		const replay = parseReplay(
			readFileSync(join(dir, 'rec', 'replay.json'), 'utf8'),
		);
		expect(replay.input).toContain('3:o');
		expect(replay.shotFrames).toEqual([6, 11, 17]);
		expect(replay.seed).toBeNull();
	});

	it('records a timed-out run, without older shots of a reused --shot-dir', async () => {
		const shotDir = join(dir, 'shots');
		mkdirSync(shotDir);
		for (const f of ['play0.png', 'play1.png']) {
			writeFileSync(join(shotDir, f), 'old');
			utimesSync(join(shotDir, f), 1, 1);
		}
		await runPlaytest(
			shooting(['play0.png'], 'timeout'),
			record('--shot-dir', shotDir),
		);
		const {result} = parseReplay(
			readFileSync(join(dir, 'rec', 'replay.json'), 'utf8'),
		);
		expect(result).toEqual({
			exitReason: 'timeout',
			shots: [{frame: 12, file: 'shots/play0.png'}],
		});
	});

	it('keeps its own shots when the --shot-dir is reused', async () => {
		const shotDir = join(dir, 'shots');
		await runPlaytest(shooting(['play0.png']), record('--shot-dir', shotDir));
		writeFileSync(join(shotDir, 'play0.png'), 'the next run');
		expect(readFileSync(join(dir, 'rec', 'shots', 'play0.png'), 'utf8')).toBe(
			'png',
		);
	});

	it('PICOPILOT_PLAYTEST_RECORD_DIR records each run into its own dir', async () => {
		const root = join(dir, 'plays');
		const env = {PATH: '/x', PICOPILOT_PLAYTEST_RECORD_DIR: root};
		const plain = ['playtest', 'run', cartPath, '--json'];
		const runs = await Promise.all(
			[1, 2, 3].map(() => runPlaytest(shooting(['play0.png']), plain, env)),
		);
		const paths = runs.map(({stdout}) => JSON.parse(stdout).replay).sort();
		expect(paths).toEqual(
			['0001', '0002', '0003'].map((n) => join(root, n, 'replay.json')),
		);
		// An explicit --record wins, and a refused run takes no number.
		const explicit = await runPlaytest(shooting([]), record(), env);
		expect(JSON.parse(explicit.stdout).replay).toBe(
			join(dir, 'rec', 'replay.json'),
		);
		await runPlaytest(shooting([]), [...plain, '--input', '3:9'], env);
		expect(readdirSync(root).sort()).toEqual(['0001', '0002', '0003']);
	});

	it('refuses to replace a recorded run, before launching PICO-8', async () => {
		mkdirSync(join(dir, 'rec'));
		const path = join(dir, 'rec', 'replay.json');
		writeFileSync(path, 'kept');
		let launched = false;
		const {stdout, exitCode} = await runPlaytest(() => {
			launched = true;
			return stubAdapter(drove('sentinel'));
		}, record());
		expect(exitCode).not.toBe(0);
		expect(stdout).toContain('playtest-replay-exists');
		expect(launched).toBe(false);
		expect(readFileSync(path, 'utf8')).toBe('kept');
	});

	it('writes no replay without PICO-8, nor without --record', async () => {
		await runPlaytest(() => stubAdapter(pico8NotFound()), record());
		expect(existsSync(join(dir, 'rec', 'replay.json'))).toBe(false);
		const {stdout} = await runPlaytest(shooting([]));
		expect(JSON.parse(stdout)).not.toHaveProperty('replay');
	});
});

describe('picopilot playtest start --record', () => {
	it('refuses a dir that already holds a recording, before starting', async () => {
		mkdirSync(join(dir, 'rec'));
		writeFileSync(join(dir, 'rec', 'replay.p8'), 'kept');
		const {stdout, exitCode} = await runPlaytest(
			() => stubAdapter(drove('sentinel')),
			['playtest', 'start', cartPath, '--record', join(dir, 'rec'), '--json'],
		);
		expect(exitCode).not.toBe(0);
		expect(stdout).toContain('playtest-replay-exists');
	});
});

describe('picopilot playtest replay', () => {
	const rec = () => join(dir, 'rec');

	/** Records a run of a scaffold-style cart; returns the blocks it drove. */
	async function recordRun(...extra: string[]): Promise<DriveOptions> {
		writeFileSync(
			cartPath,
			'pico-8 cartridge // http://www.pico-8.com\nversion 42\n__lua__\n#include main.lua\n',
		);
		writeFileSync(join(dir, 'main.lua'), 'function _update() v1=1 end\n');
		const seen: {options?: DriveOptions} = {};
		await runPlaytest(
			() => stubAdapter(drove('timeout'), seen),
			['playtest', 'run', cartPath, '--record', rec(), ...extra, '--json'],
		);
		return seen.options!;
	}

	async function replay(...extra: string[]) {
		const seen: {options?: DriveOptions} = {};
		const {stdout, exitCode} = await runPlaytest(
			() => stubAdapter(drove('sentinel'), seen),
			['playtest', 'replay', rec(), ...extra, '--json'],
		);
		return {stdout, exitCode, driven: seen.options};
	}

	const text = (o: DriveOptions | undefined) =>
		readFileSync(o!.cartPath, 'utf8');

	it.each([
		['the generic input', []],
		[
			'input, frames and a seed',
			['--input', '3-9:right', '--frames', '20', '--seed', '7'],
		],
	])('drives the same cart and blocks as the run: %s', async (_n, extra) => {
		const original = await recordRun(...extra);
		const {stdout, exitCode, driven} = await replay();
		expect(exitCode).toBe(0);
		expect(driven!.blocks).toEqual(original.blocks);
		expect(text(driven)).toBe(text(original));
		expect(JSON.parse(stdout)).toMatchObject({
			exitReason: 'sentinel',
			cartMatches: true,
			currentCart: 'same',
			recorded: {exitReason: 'timeout'},
		});
	});

	it('plays the recorded cart after the game changed, and says it changed', async () => {
		await recordRun();
		writeFileSync(join(dir, 'main.lua'), 'function _update() v2=1 end\n');
		const {stdout, driven} = await replay();
		expect(text(driven)).toContain('v1=1');
		expect(JSON.parse(stdout)).toMatchObject({
			cartMatches: true,
			currentCart: 'changed',
		});
		rmSync(cartPath);
		expect(JSON.parse((await replay()).stdout).currentCart).toBe('missing');
	});

	it('--cart plays the recorded input on another cart, and says so', async () => {
		const original = await recordRun('--input', '5:x');
		writeFileSync(join(dir, 'main.lua'), 'function _update() v2=1 end\n');
		const {stdout, driven} = await replay('--cart', cartPath);
		expect(text(driven)).toContain('v2=1');
		expect(driven!.blocks).toEqual(original.blocks);
		expect(JSON.parse(stdout)).toMatchObject({
			cart: cartPath,
			cartMatches: false,
		});
	});

	it('leaves the recording untouched', async () => {
		await recordRun();
		const snap = () =>
			readdirSync(rec(), {recursive: true, withFileTypes: true})
				.filter((e) => e.isFile())
				.map((e) => {
					const p = join(e.parentPath, e.name);
					return [p, readFileSync(p, 'utf8')];
				})
				.sort();
		const before = snap();
		const {driven} = await replay();
		expect(driven!.shotDir.startsWith(tmpdir())).toBe(true);
		expect(driven!.shotDir.startsWith(rec())).toBe(false);
		expect(snap()).toEqual(before);
	});

	it.each([
		[
			'an edited recorded cart',
			() => writeFileSync(join(rec(), 'replay.p8'), CART_TEXT),
			'playtest-replay-cart-changed',
		],
		[
			'a lost recorded cart',
			() => rmSync(join(rec(), 'replay.p8')),
			'cart-not-found',
		],
		[
			'a damaged replay.json',
			() => writeFileSync(join(rec(), 'replay.json'), '{}'),
			'playtest-replay-invalid',
		],
		[
			'no replay.json',
			() => rmSync(join(rec(), 'replay.json')),
			'playtest-replay-not-found',
		],
	])('refuses %s without launching PICO-8', async (_name, damage, code) => {
		await recordRun();
		damage();
		const {stdout, exitCode, driven} = await replay();
		expect(exitCode).not.toBe(0);
		expect(stdout).toContain(code);
		expect(driven).toBeUndefined();
	});

	it('returns pico8-not-found without PICO-8', async () => {
		await recordRun();
		const {stdout, exitCode} = await runPlaytest(
			() => stubAdapter(pico8NotFound()),
			['playtest', 'replay', rec(), '--json'],
		);
		expect(exitCode).not.toBe(0);
		expect(stdout).toContain('set PICO8_PATH or install PICO-8');
	});
});

describe('picopilot playtest run: how long a run lasts', () => {
	async function run(...extra: string[]) {
		const seen: {options?: DriveOptions} = {};
		const {stdout} = await runPlaytest(
			() => stubAdapter(drove('sentinel'), seen),
			['playtest', 'run', cartPath, ...extra, '--json'],
		);
		const cmds = new BlockDecoder().push(seen.options!.blocks);
		return {
			out: JSON.parse(stdout),
			backstopMs: seen.options!.backstopMs,
			frames: cmds.filter((c) => c.op === 'step').length,
			held: cmds.flatMap((c) => (c.op === 'input' ? [c.held] : [])),
		};
	}

	it('plays the whole --input when --frames is not given', async () => {
		const {out, frames, held, backstopMs} = await run(
			'--input',
			'5:o, 900-1200:right',
		);
		expect(frames).toBe(1211);
		expect(held).toContain(0b10);
		expect(out).not.toHaveProperty('warning');
		// The cart plays in real time (~34ms a frame): the backstop must allow it.
		expect(backstopMs).toBeGreaterThan(1211 * 34 + 10_000);
	});

	it('keeps the short default run without --input, or with a short one', async () => {
		expect((await run()).frames).toBe(40);
		expect((await run('--input', 'z')).frames).toBe(40);
	});

	it('names the input an explicit --frames cuts off', async () => {
		const {out, frames} = await run(
			'--input',
			'5:o, 30-50:x',
			'--frames',
			'40',
		);
		expect(frames).toBe(40);
		expect(out.warning).toContain('30-50:x');
		expect(out.warning).not.toContain('5:o');
	});

	it('an explicit --backstop-ms wins', async () => {
		expect((await run('--backstop-ms', '1234')).backstopMs).toBe(1234);
	});
});
