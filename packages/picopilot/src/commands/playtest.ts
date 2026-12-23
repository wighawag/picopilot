import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	statSync,
	writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {
	basename,
	dirname,
	isAbsolute,
	join,
	relative,
	resolve,
	sep,
} from 'node:path';
import {type Cli, Cli as IncurCli, z} from 'incur';
import {CartParseError} from '../engine/cart/index.js';
import {
	buildDriveHarness,
	cartContentHash,
	DEFAULT_ACK_TIMEOUT_MS,
	DEFAULT_IDLE_TIMEOUT_MS,
	defaultShotFrames,
	DONE_SENTINEL,
	DriveError,
	formatInputScript,
	framesForInput,
	GENERIC_INPUT,
	type Pico8Adapter,
	PICO8_NOT_FOUND_MARKER,
	parseButtons,
	parseInputScript,
	parseReplay,
	type Replay,
	REPLAY_CART_FILE,
	REPLAY_FILE,
	ReplayError,
	type ScriptedPress,
	selfContainedCart,
	serializeReplay,
	SessionClient,
	type SessionRecording,
	SessionRegistry,
	sessionExists,
	SHOT_BASENAME,
	spawnSessionDaemon,
	type SessionRequest,
	type SessionResponse,
	type SessionResponseValue,
} from '../engine/pico8/index.js';
import {
	createShellAdapterFactory,
	PICO8_ENV,
	type Pico8AdapterFactory,
	pico8NotFoundError,
} from './pico8-env.js';
import {makeReadInclude} from './cart-includes.js';
import {VERSION} from '../version.js';

/**
 * Injects the PICO-8 adapter `playtest` uses (defaults to the shell adapter over
 * native `pico8 -x`). Mirrors `run`'s `Pico8AdapterFactory` seam: a test passes a
 * stub to drive the drive-orchestration + the absent path WITHOUT the paid
 * binary, and to isolate the child `env` (its `PICO8_PATH`/`PATH`).
 */
export type {Pico8AdapterFactory} from './pico8-env.js';

const defaultAdapterFactory: Pico8AdapterFactory = createShellAdapterFactory();

/**
 * The default backstop: kill a driven cart that never signals/exits after this
 * many ms, plus {@link BACKSTOP_MS_PER_COMMAND} for each command sent. The cart
 * plays in REAL TIME, one command per frame (about 34ms at 30fps), so a fixed
 * limit would kill a long run that is doing fine.
 */
const BASE_BACKSTOP_MS = 20_000;
const BACKSTOP_MS_PER_COMMAND = 50;

/** How long `start` waits for the daemon to become READY (socket) or report absent. */
const START_READY_TIMEOUT_MS = 15_000;
/** How often `start` polls for the daemon's readiness/absence markers. */
const START_POLL_MS = 50;

/** Resolves a path argument to an absolute path (relative to cwd). */
function resolvePath(p: string): string {
	return isAbsolute(p) ? p : resolve(process.cwd(), p);
}

/** `to` relative to `fromDir`, with `/` separators on every platform. */
function portablePath(fromDir: string, to: string): string {
	return relative(fromDir, to).split(sep).join('/');
}

/** A file's modification time, or `undefined` when it does not exist. */
function modifiedAt(path: string): number | undefined {
	return statSync(path, {throwIfNoEntry: false})?.mtimeMs;
}

/** A small sleep for the `start` readiness poll. */
function sleep(ms: number): Promise<void> {
	return new Promise((r) => setTimeout(r, ms));
}

/**
 * Registers `picopilot playtest`, the driven-playtest command group (ADR-0011).
 * The ROOT command (`playtest <cart>`) is the ONE-SHOT driver (US #1-5,7-11): it
 * sends the whole scripted input up front and captures gameplay in one envelope.
 * The SUBCOMMANDS are the RESUMABLE LIVE SESSION (US #6, the "A" model): `start`
 * launches a persistent driven process the agent addresses BY ID, and `step` /
 * `input` / `shot` / `stop` / `status` drive it across SEPARATE invocations while
 * the game stays alive + paused between turns, over the same verified block+ACK
 * transport. The cart-side drive-transform is reused UNCHANGED (see `drive.ts`).
 *
 * PICO-8 absent -> structured `pico8-not-found` + nonzero exit (mirrors `run`),
 * never a crash or a hang. The CI-testable surface is the pure transform + the
 * session handshake core (against a fake process); a live multi-turn session is
 * the manual/opt-in tier.
 *
 * @param adapterFactory injects the adapter (defaults to the shell adapter);
 *   tests pass a stub to drive present/absent without the real binary.
 */
export function registerPlaytest(
	cli: Cli.Cli,
	adapterFactory: Pico8AdapterFactory = defaultAdapterFactory,
): void {
	cli.command(buildPlaytestGroup(adapterFactory));
}

/** What a whole driven run reports (`run` and `replay`). */
const RUN_OUTPUT = z.object({
	screenshots: z
		.array(z.string())
		.describe(
			'Absolute paths of the gameplay PNG screenshots the driven cart produced.',
		),
	printh: z
		.string()
		.describe('Captured stdout (the cart ACKs + printh + the sentinel).'),
	exitReason: z
		.enum(['sentinel', 'timeout', 'exit'])
		.describe(
			'sentinel = cart signalled done; timeout = backstop fired; exit = PICO-8 quit.',
		),
	shotDir: z.string().describe('The dir screenshots were written to.'),
	steps: z
		.number()
		.int()
		.describe('The number of driven-run command blocks sent to the cart.'),
	shotCount: z
		.number()
		.int()
		.describe(
			'The number of screenshots the script requested (SHOT commands).',
		),
	seeded: z
		.boolean()
		.describe('Whether a --seed was injected (deterministic replay).'),
});

/**
 * Builds the `playtest` command GROUP: `playtest run <cart>` (the one-shot
 * driver, US #1-5,7-11), `playtest replay` (a recorded run again, ADR-0021), plus
 * the resumable LIVE session verbs `start`/`step`/
 * `input`/`shot`/`stop`/`status` (US #6). `playtest` is a verb group (not a bare
 * `playtest <cart>`) because the resumable session needs first-class sibling verbs
 * that a bare positional-arg root would swallow; see the ## Decisions note in the
 * task. The one-shot's behaviour + flags are unchanged, only its path moved from
 * `playtest <cart>` to `playtest run <cart>`.
 */
function buildPlaytestGroup(adapterFactory: Pico8AdapterFactory): Cli.Cli {
	const playtest = IncurCli.create('playtest', {
		description:
			'Drive an arbitrary cart through input and capture LIVE gameplay (not the title). `playtest run <cart>` is a one-shot scripted drive (--record keeps it, `replay` plays it again); `start`/`step`/`input`/`shot`/`stop` are a resumable LIVE session you play across turns. Transforms a throwaway copy of the cart (btn/btnp -> serial, harness-owned frame loop); your cart is untouched. Requires PICO-8.',
	});

	playtest.command('run', {
		description:
			'One-shot: drive an arbitrary cart through a scripted input and capture LIVE gameplay (not the title) in ONE structured envelope. Transforms a throwaway copy of the cart; your cart is untouched. Requires PICO-8.',
		args: z.object({
			cart: z
				.string()
				.default('main.p8')
				.describe(
					'The .p8 cart to playtest. Defaults to main.p8 in the current folder.',
				),
		}),
		options: z.object({
			input: z
				.string()
				.optional()
				.describe(
					'Scripted input. Either a bare list of buttons ("z", "o right") = pressed at frame 0, or a timeline of "frame:button"/"from-to:button" ("3:o, 18-22:o, 20:right"). A button is a name (o/x/left/right/up/down, aliases l/r/u/d, PICO-8 keys z/x) or a bit 0..5. Omit for the generic one-button/runner/flappy driver.',
				),
			seed: z
				.number()
				.int()
				.optional()
				.describe(
					'Opt-in determinism: inject srand(n) at cart start so an otherwise-random cart replays identically. Omitted = no srand injected (never silent).',
				),
			frames: z
				.number()
				.int()
				.positive()
				.optional()
				.describe(
					'How many frames to drive the cart for, in real time (30 or 60 per second). Defaults to just after the last --input, and at least 40.',
				),
			shotDir: z
				.string()
				.optional()
				.describe(
					"Where PICO-8 writes gameplay screenshots (-desktop). Defaults to an isolated temp dir (or the recording's shots/ with --record); NEVER ~/Desktop.",
				),
			record: z
				.string()
				.optional()
				.describe(
					'Keep this run in <dir>: replay.json (the exact input timeline, frames, seed), a copy of the cart and the screenshots. `playtest replay <dir>` plays it again. Refused if the dir already holds a recording. Add --seed if the cart uses rnd(), or the same input may not play out the same way.',
				),
			sentinel: z
				.string()
				.default(DONE_SENTINEL)
				.describe(
					'The stdout line that ends the run. The driven cart printh-es this on QUIT.',
				),
			backstopMs: z
				.number()
				.int()
				.positive()
				.optional()
				.describe(
					'Safety backstop: kill PICO-8 after this many ms if it never signals. Defaults to 20s plus time for the frames driven.',
				),
		}),
		env: PLAYTEST_RUN_ENV,
		output: RUN_OUTPUT.extend({
			warning: z
				.string()
				.optional()
				.describe('Set when --frames is too short to play all of --input.'),
			replay: z
				.string()
				.optional()
				.describe(
					'When the run was recorded: the absolute path of its replay.json.',
				),
		}),
		examples: [
			{description: 'Playtest main.p8 with the generic driver (one-shot)'},
			{
				description: 'Drive a specific cart with a scripted input (one-shot)',
				args: {cart: 'game.p8'},
				options: {input: '3:4, 18-22:4, 20:1'},
			},
			{
				description: 'Deterministic replay with a fixed seed',
				args: {cart: 'game.p8'},
				options: {seed: 1, input: '3:4'},
			},
			{
				description: 'Record the run into a folder',
				args: {cart: 'game.p8'},
				options: {seed: 1, input: '3:o', record: 'replays/first-jump'},
			},
		],
		async run(ctx: any) {
			return runOneShot(
				{
					args: ctx.args,
					options: ctx.options,
					env: ctx.env,
					error: ctx.error,
					ok: ctx.ok as (value: unknown, extra?: unknown) => never,
				},
				adapterFactory,
			);
		},
	});

	playtest.command('replay', {
		description:
			'Play a recorded run again: the same cart, input, frames, seed and screenshots as `playtest run --record` kept. Plays the copy of the cart in the recording, so it works after the game has changed; --cart plays the same input on another cart (did the fix change the outcome?). A cart that uses rnd() unseeded or reads the clock may play differently. Requires PICO-8.',
		args: z.object({
			replay: z
				.string()
				.describe('The recording: its dir, or the replay.json in it.'),
		}),
		options: z.object({
			cart: z
				.string()
				.optional()
				.describe(
					'Play the recorded input on this cart instead of the recorded one.',
				),
			shotDir: z
				.string()
				.optional()
				.describe(
					'Where PICO-8 writes the screenshots. Defaults to an isolated temp dir, so the recorded ones are kept.',
				),
			backstopMs: z
				.number()
				.int()
				.positive()
				.optional()
				.describe(
					'Safety backstop: kill PICO-8 after this many ms if it never signals. Defaults to 20s plus time for the frames driven.',
				),
		}),
		env: PLAYTEST_ENV,
		output: RUN_OUTPUT.extend({
			cart: z.string().describe('The cart that was played.'),
			cartMatches: z
				.boolean()
				.describe(
					'Whether that is the cart that was recorded (false only with --cart).',
				),
			currentCart: z
				.enum(['same', 'changed', 'missing'])
				.describe(
					'The cart the run was recorded from, as it is now, against the recording.',
				),
			recorded: z
				.object({
					exitReason: z.enum(['sentinel', 'timeout', 'exit']),
					screenshots: z.array(z.string()),
				})
				.describe('What the recorded run produced, to compare against.'),
		}),
		examples: [
			{
				description: 'Play a recorded run again',
				args: {replay: 'replays/first-jump'},
			},
			{
				description: 'Play its input on the current game',
				args: {replay: 'replays/first-jump'},
				options: {cart: 'main.p8'},
			},
		],
		async run(ctx: any) {
			return runReplay(
				{
					args: ctx.args,
					options: ctx.options,
					env: ctx.env,
					error: ctx.error,
					ok: ctx.ok as (value: unknown, extra?: unknown) => never,
				},
				adapterFactory,
			);
		},
	});

	registerSessionVerbs(playtest as unknown as Cli.Cli);
	return playtest as unknown as Cli.Cli;
}

/**
 * When set, every `playtest run` and `playtest start` without its own `--record` is recorded into a
 * fresh numbered dir under it. For a harness that wants every run an agent makes
 * (the game-jam bench) without relying on the agent to ask.
 */
const RECORD_DIR_ENV = 'PICOPILOT_PLAYTEST_RECORD_DIR';

/** The env schema the whole `playtest` group shares (locates the binary, isolated). */
const PLAYTEST_ENV = PICO8_ENV;

/** What the commands that drive a whole run at once also read. */
const PLAYTEST_RUN_ENV = PLAYTEST_ENV.extend({
	[RECORD_DIR_ENV]: z
		.string()
		.optional()
		.describe(
			'Record every `playtest run` and `playtest start` that has no --record of its own into a numbered dir (0001, 0002, ...) under this one.',
		),
});

/** A structured command failure (incur's `error(...)` payload). */
interface CommandError {
	code: string;
	message: string;
	exitCode: number;
}

/** One whole run to drive: everything resolved, no defaults left to apply. */
interface DrivePlan {
	readonly cartText: string;
	readonly readInclude?: (includePath: string) => string | undefined;
	readonly presses: readonly ScriptedPress[];
	readonly frames: number;
	readonly shotFrames: readonly number[];
	readonly seed?: number;
	readonly sentinel: string;
	/** Defaults to one that fits the length of the run. */
	readonly backstopMs?: number;
	/** Picks the shot dir; called only once the plan is known to be drivable. */
	readonly shotDir: () => string;
}

/** The part of the envelope `run` and `replay` share. */
interface DriveOutcome {
	readonly screenshots: string[];
	readonly printh: string;
	readonly exitReason: 'sentinel' | 'timeout' | 'exit';
	readonly shotDir: string;
	readonly steps: number;
	readonly shotCount: number;
	readonly seeded: boolean;
}

/**
 * Drives one planned run: build the throwaway driven cart, pipe the whole script
 * as fixed-size blocks, collect the screenshots. The ONE drive path behind both
 * `playtest run` and `playtest replay` (ADR-0021), so a replay cannot drift from
 * the run it repeats.
 */
async function drivePlan(
	plan: DrivePlan,
	adapter: Pico8Adapter,
): Promise<
	| {
			ok: true;
			outcome: DriveOutcome;
			/** The shots THIS run wrote (a reused shot dir may hold older ones). */
			shots: {frame: number; path: string}[];
	  }
	| {ok: false; error: CommandError}
> {
	let harness;
	try {
		harness = buildDriveHarness(plan.cartText, {
			presses: plan.presses,
			frames: plan.frames,
			shotFrames: plan.shotFrames,
			seed: plan.seed,
			sentinel: plan.sentinel,
			readInclude: plan.readInclude,
		});
	} catch (e) {
		if (e instanceof DriveError) {
			return {
				ok: false,
				error: {code: e.code, message: e.message, exitCode: 1},
			};
		}
		throw e;
	}

	const shotDir = plan.shotDir();
	mkdirSync(shotDir, {recursive: true});
	const drivenCart = join(shotDir, 'driven.p8');
	writeFileSync(drivenCart, harness.cartText);

	const expected = [...plan.shotFrames]
		.sort((a, b) => a - b)
		.map((frame, i) => {
			const path = join(shotDir, `${harness.shotBasename}${i}.png`);
			return {frame, path, before: modifiedAt(path)};
		});

	const result = await adapter.drive({
		cartPath: drivenCart,
		shotDir,
		blocks: harness.blocks,
		sentinel: plan.sentinel,
		backstopMs:
			plan.backstopMs ??
			BASE_BACKSTOP_MS + harness.script.length * BACKSTOP_MS_PER_COMMAND,
	});
	if (!result.ok) return {ok: false, error: pico8NotFoundError(result)};

	return {
		ok: true,
		outcome: {
			screenshots: [...result.value.screenshots],
			printh: result.value.printh,
			exitReason: result.value.exitReason,
			shotDir,
			steps: harness.script.length,
			shotCount: harness.shotCount,
			seeded: plan.seed !== undefined,
		},
		shots: expected
			.filter(({path, before}) => {
				const after = modifiedAt(path);
				return after !== undefined && after !== before;
			})
			.map(({frame, path}) => ({frame, path})),
	};
}

/** The next steps to offer when a driven run hit the backstop. */
function timeoutCta(exitReason: DriveOutcome['exitReason']) {
	if (exitReason !== 'timeout') return undefined;
	return {
		cta: {
			description:
				'The driven cart never printed the done-sentinel (backstop fired). Check for a fault:',
			commands: [
				{
					command: 'verify',
					description: 'Run the static gate (tokens + lint + integrity).',
				},
				{
					command: 'run',
					description: 'Boot the cart on its own to see what it draws.',
				},
			],
		},
	};
}

/** The refusal to record into a dir that already holds a recording, if it does. */
function existingRecording(dir: string | undefined): CommandError | undefined {
	if (dir === undefined) return undefined;
	const path = [REPLAY_FILE, REPLAY_CART_FILE]
		.map((name) => join(dir, name))
		.find((p) => existsSync(p));
	if (path === undefined) return undefined;
	return {
		code: 'playtest-replay-exists',
		message: `${path} already exists (a recorded run is never overwritten); record into another dir, or delete that one first`,
		exitCode: 1,
	};
}

/** Creates the next free numbered dir under `root` (safe with parallel runs). */
function nextRecordDir(root: string): string {
	mkdirSync(root, {recursive: true});
	const taken = readdirSync(root)
		.filter((name) => /^\d+$/.test(name))
		.map(Number);
	for (let n = Math.max(0, ...taken) + 1; ; n++) {
		const dir = join(root, String(n).padStart(4, '0'));
		try {
			mkdirSync(dir);
			return dir;
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
		}
	}
}

/**
 * The ONE-SHOT handler: resolve the input and the defaults into a
 * {@link DrivePlan}, drive it, and keep the run when asked to.
 */
async function runOneShot<R>(
	ctx: {
		args: {cart: string};
		options: {
			input?: string;
			seed?: number;
			frames?: number;
			shotDir?: string;
			record?: string;
			sentinel: string;
			backstopMs?: number;
		};
		env: {PICO8_PATH?: string; PATH?: string; [RECORD_DIR_ENV]?: string};
		error: (e: CommandError) => R;
		ok: (value: unknown, extra?: unknown) => R;
	},
	adapterFactory: Pico8AdapterFactory,
): Promise<R> {
	const {args, options, env, error, ok} = ctx;
	const cartPath = resolvePath(args.cart);

	if (!existsSync(cartPath)) {
		return error({
			code: 'cart-not-found',
			message: `no cart at ${cartPath}`,
			exitCode: 1,
		});
	}

	let recordDir =
		options.record !== undefined ? resolvePath(options.record) : undefined;
	const taken = existingRecording(recordDir);
	if (taken !== undefined) return error(taken);
	const recordRoot = env[RECORD_DIR_ENV];

	// Resolve the defaults HERE, so a recording holds the run that was played.
	let presses = GENERIC_INPUT;
	if (options.input !== undefined) {
		try {
			presses = parseInputScript(options.input);
		} catch (e) {
			if (e instanceof DriveError) {
				return error({code: e.code, message: e.message, exitCode: 1});
			}
			throw e;
		}
	}

	// The generic input is tuned to the default length, so it does not extend it.
	const frames =
		options.frames ??
		framesForInput(options.input === undefined ? [] : presses);
	const shotFrames = defaultShotFrames(frames);
	const cut =
		options.input === undefined ? [] : presses.filter((p) => p.to >= frames);

	// Every include is read ONCE, so the recorded cart is exactly the driven one
	// even if the game is edited while it plays.
	const cartText = readFileSync(cartPath, 'utf8');
	const readInclude = memoize(makeReadInclude(cartPath));

	const driven = await drivePlan(
		{
			cartText,
			readInclude,
			presses,
			frames,
			shotFrames,
			seed: options.seed,
			sentinel: options.sentinel,
			backstopMs: options.backstopMs,
			shotDir() {
				if (recordDir === undefined && recordRoot) {
					recordDir = nextRecordDir(resolvePath(recordRoot));
				}
				if (options.shotDir !== undefined) return resolvePath(options.shotDir);
				if (recordDir !== undefined) return join(recordDir, 'shots');
				return mkdtempSync(join(tmpdir(), 'picopilot-playtest-'));
			},
		},
		adapterFactory(env as NodeJS.ProcessEnv),
	);
	if (!driven.ok) return error(driven.error);

	let replay: string | undefined;
	if (recordDir !== undefined) {
		// The recording keeps its OWN shots: a shared --shot-dir is overwritten by
		// the next run.
		const keptDir = join(recordDir, 'shots');
		mkdirSync(keptDir, {recursive: true});
		const shots = driven.shots.map(({frame, path}) => {
			const kept = join(keptDir, basename(path));
			if (kept !== path) copyFileSync(path, kept);
			return {frame, file: portablePath(recordDir as string, kept)};
		});
		writeFileSync(
			join(recordDir, REPLAY_CART_FILE),
			selfContainedCart(cartText, readInclude),
		);
		replay = join(recordDir, REPLAY_FILE);
		writeFileSync(
			replay,
			serializeReplay({
				tool: VERSION,
				cart: {
					path: portablePath(recordDir, cartPath),
					sha256: cartContentHash(cartText, readInclude),
				},
				input: formatInputScript(presses),
				frames,
				shotFrames,
				seed: options.seed ?? null,
				result: {exitReason: driven.outcome.exitReason, shots},
			}),
		);
	}

	return ok(
		{
			...driven.outcome,
			...(cut.length > 0
				? {
						warning: `the run stopped after ${frames} frames, before the end of this input: ${formatInputScript(cut)}. Raise --frames, or leave it out to play the whole input.`,
					}
				: {}),
			...(replay !== undefined ? {replay} : {}),
		},
		timeoutCta(driven.outcome.exitReason),
	);
}

/**
 * The `playtest replay` handler: drive a recorded run again. It plays the cart
 * kept in the recording (or `--cart`), and says whether that is the recorded
 * cart and whether the game has changed since (ADR-0021).
 */
async function runReplay<R>(
	ctx: {
		args: {replay: string};
		options: {cart?: string; shotDir?: string; backstopMs: number};
		env: {PICO8_PATH?: string; PATH?: string};
		error: (e: CommandError) => R;
		ok: (value: unknown, extra?: unknown) => R;
	},
	adapterFactory: Pico8AdapterFactory,
): Promise<R> {
	const {args, options, env, error, ok} = ctx;
	const given = resolvePath(args.replay);
	const path = statSync(given, {throwIfNoEntry: false})?.isDirectory()
		? join(given, REPLAY_FILE)
		: given;
	if (!existsSync(path)) {
		return error({
			code: 'playtest-replay-not-found',
			message: `no replay at ${path} (record one with \`playtest run --record <dir>\`)`,
			exitCode: 1,
		});
	}

	let replay: Replay;
	try {
		replay = parseReplay(readFileSync(path, 'utf8'));
	} catch (e) {
		if (e instanceof ReplayError) {
			return error({
				code: e.code,
				message: `${path}: ${e.message}`,
				exitCode: 1,
			});
		}
		throw e;
	}

	const dir = dirname(path);
	const cartPath =
		options.cart !== undefined
			? resolvePath(options.cart)
			: join(dir, REPLAY_CART_FILE);
	if (!existsSync(cartPath)) {
		return error({
			code: 'cart-not-found',
			message:
				options.cart !== undefined
					? `no cart at ${cartPath}`
					: `the recording has lost its cart (${cartPath}); pass --cart <path> to play its input on another one`,
			exitCode: 1,
		});
	}

	const cartText = readFileSync(cartPath, 'utf8');
	const readInclude = memoize(makeReadInclude(cartPath));
	const cartMatches = hashOf(cartText, readInclude) === replay.cart.sha256;
	if (!cartMatches && options.cart === undefined) {
		return error({
			code: 'playtest-replay-cart-changed',
			message: `${cartPath} is not the cart that was recorded (its content hash differs from ${replay.cart.sha256}); pass --cart ${cartPath} to play it anyway`,
			exitCode: 1,
		});
	}

	const driven = await drivePlan(
		{
			cartText,
			readInclude,
			presses: parseInputScript(replay.input),
			frames: replay.frames,
			shotFrames: replay.shotFrames,
			seed: replay.seed ?? undefined,
			sentinel: DONE_SENTINEL,
			backstopMs: options.backstopMs,
			shotDir: () =>
				options.shotDir !== undefined
					? resolvePath(options.shotDir)
					: mkdtempSync(join(tmpdir(), 'picopilot-replay-')),
		},
		adapterFactory(env as NodeJS.ProcessEnv),
	);
	if (!driven.ok) return error(driven.error);

	return ok(
		{
			...driven.outcome,
			cart: cartPath,
			cartMatches,
			currentCart: currentCartState(resolve(dir, replay.cart.path), replay),
			recorded: {
				exitReason: replay.result.exitReason,
				screenshots: replay.result.shots.map(({file}) => resolve(dir, file)),
			},
		},
		timeoutCta(driven.outcome.exitReason),
	);
}

/** How the cart a run was recorded from compares with the recording today. */
function currentCartState(
	path: string,
	replay: Replay,
): 'same' | 'changed' | 'missing' {
	if (!existsSync(path)) return 'missing';
	const hash = hashOf(readFileSync(path, 'utf8'), makeReadInclude(path));
	return hash === replay.cart.sha256 ? 'same' : 'changed';
}

/** {@link cartContentHash}, or `undefined` for text that is not a cart. */
function hashOf(
	cartText: string,
	readInclude: (includePath: string) => string | undefined,
): string | undefined {
	try {
		return cartContentHash(cartText, readInclude);
	} catch (e) {
		if (e instanceof CartParseError) return undefined;
		throw e;
	}
}

/** `read`, asking for each include only once. */
function memoize(
	read: (includePath: string) => string | undefined,
): (includePath: string) => string | undefined {
	const seen = new Map<string, string | undefined>();
	return (includePath) => {
		if (!seen.has(includePath)) seen.set(includePath, read(includePath));
		return seen.get(includePath);
	};
}

// ---------------------------------------------------------------------------
// The RESUMABLE LIVE SESSION verbs (US #6, the "A" model).
// ---------------------------------------------------------------------------

/** The structured output shape the session verbs return. */
const SESSION_OUTPUT = z.object({
	id: z.string().describe('The session id to address in later verbs.'),
	frame: z
		.number()
		.int()
		.describe('Total frames the session has advanced so far.'),
	alive: z
		.boolean()
		.describe(
			'Whether the session is still alive (the game is paused, ready).',
		),
	ack: z
		.string()
		.optional()
		.describe('The cart ACK line for this command (settled-frame proof).'),
	screenshot: z
		.string()
		.optional()
		.describe('For `shot`: the absolute path of the captured frame PNG.'),
	shotName: z
		.string()
		.optional()
		.describe('For `shot`: the basename the cart named the capture.'),
	shotDir: z
		.string()
		.optional()
		.describe('The dir the session writes screenshots into (never ~/Desktop).'),
	replay: z
		.string()
		.optional()
		.describe(
			'For a recorded session: its replay.json, kept up to date after every verb.',
		),
});

/** Registers `start`/`step`/`input`/`shot`/`stop`/`status` on the group. */
function registerSessionVerbs(playtest: Cli.Cli): void {
	// --- playtest start <cart> -------------------------------------------------
	playtest.command('start', {
		description:
			'Start a RESUMABLE live playtest session on a cart: launches a persistent driven PICO-8 (paused) and returns a session id you drive with step/input/shot/stop across turns. Requires PICO-8; absent -> structured pico8-not-found.',
		args: z.object({
			cart: z
				.string()
				.default('main.p8')
				.describe('The .p8 cart to start a session on. Defaults to main.p8.'),
		}),
		options: z.object({
			id: z
				.string()
				.optional()
				.describe(
					'A session id to use (1-64 chars of [A-Za-z0-9._-]). Omit for a fresh random id.',
				),
			seed: z
				.number()
				.int()
				.optional()
				.describe(
					'Opt-in determinism: inject srand(n) at cart start (never silent).',
				),
			idleTimeoutMs: z
				.number()
				.int()
				.positive()
				.default(DEFAULT_IDLE_TIMEOUT_MS)
				.describe(
					'Orphan reap: tear the session (and PICO-8) down after this idle window.',
				),
			ackTimeoutMs: z
				.number()
				.int()
				.positive()
				.default(DEFAULT_ACK_TIMEOUT_MS)
				.describe(
					'Per-command deadline to wait for the cart ACK before failing.',
				),
			record: z
				.string()
				.optional()
				.describe(
					'Keep this session in <dir>, like `playtest run --record`: every input, step and shot. `playtest replay <dir>` plays it again in one go.',
				),
		}),
		env: PLAYTEST_RUN_ENV,
		output: SESSION_OUTPUT,
		examples: [
			{description: 'Start a session on main.p8'},
			{
				description: 'Start a named, seeded session',
				args: {cart: 'game.p8'},
				options: {id: 'run1', seed: 1},
			},
		],
		async run({args, options, env, error, ok}) {
			const cartPath = resolvePath(args.cart);
			if (!existsSync(cartPath)) {
				return error({
					code: 'cart-not-found',
					message: `no cart at ${cartPath}`,
					exitCode: 1,
				});
			}

			// Resolve/validate the session id and its controlled on-disk layout.
			const registry = new SessionRegistry();
			let id: string;
			try {
				id =
					options.id !== undefined
						? SessionRegistry.validateId(options.id)
						: SessionRegistry.freshId();
			} catch (e) {
				return error({
					code: 'playtest-session-id-invalid',
					message: e instanceof Error ? e.message : String(e),
					exitCode: 1,
				});
			}
			if (options.id !== undefined && sessionExists(registry.resolve(id))) {
				return error({
					code: 'playtest-session-exists',
					message: `a session "${id}" is already running; stop it first or use a new id`,
					exitCode: 1,
				});
			}
			let recordDir =
				options.record !== undefined ? resolvePath(options.record) : undefined;
			const taken = existingRecording(recordDir);
			if (taken !== undefined) return error(taken);
			const paths = registry.create(id);
			const cartText = readFileSync(cartPath, 'utf8');
			const readInclude = memoize(makeReadInclude(cartPath));

			// Build the throwaway driven cart from a COPY (the shim + optional srand).
			// The blocks are ignored: a live session drives commands per-verb.
			let harness;
			try {
				harness = buildDriveHarness(cartText, {
					seed: options.seed,
					shotBasename: SHOT_BASENAME,
					readInclude,
				});
			} catch (e) {
				if (e instanceof DriveError) {
					registry.remove(id);
					return error({code: e.code, message: e.message, exitCode: 1});
				}
				throw e;
			}
			const drivenCart = join(paths.dir, 'driven.p8');
			writeFileSync(drivenCart, harness.cartText);

			const recordRoot = env[RECORD_DIR_ENV];
			if (recordDir === undefined && recordRoot) {
				recordDir = nextRecordDir(resolvePath(recordRoot));
			}
			let recording: SessionRecording | undefined;
			if (recordDir !== undefined) {
				mkdirSync(recordDir, {recursive: true});
				writeFileSync(
					join(recordDir, REPLAY_CART_FILE),
					selfContainedCart(cartText, readInclude),
				);
				recording = {
					dir: recordDir,
					tool: VERSION,
					cart: {
						path: portablePath(recordDir, cartPath),
						sha256: cartContentHash(cartText, readInclude),
					},
					seed: options.seed ?? null,
				};
			}

			// Spawn the detached daemon, then wait for it to become READY (socket) or
			// report PICO-8 ABSENT (marker), or time out.
			spawnSessionDaemon({
				id,
				paths,
				cartPath: drivenCart,
				shotBasename: SHOT_BASENAME,
				idleTimeoutMs: options.idleTimeoutMs,
				ackTimeoutMs: options.ackTimeoutMs,
				recording,
			});

			const readiness = await waitForReady(paths, START_READY_TIMEOUT_MS);
			if (readiness === 'absent') {
				registry.remove(id);
				return error({
					code: 'pico8-not-found',
					message:
						'PICO-8 is not installed. set PICO8_PATH or install PICO-8 (needs: pico8)',
					exitCode: 1,
				});
			}
			if (readiness === 'timeout') {
				registry.remove(id);
				return error({
					code: 'playtest-session-start-failed',
					message: `the session daemon did not become ready within ${START_READY_TIMEOUT_MS}ms`,
					exitCode: 1,
				});
			}

			return ok(
				{id, frame: 0, alive: true, shotDir: paths.shotDir},
				{
					cta: {
						description: `Session "${id}" is live and paused. Drive it:`,
						commands: [
							{
								command: `playtest input ${id} "right o"`,
								description: 'Hold buttons for the next steps.',
							},
							{
								command: `playtest step ${id} --frames 30`,
								description: 'Advance exactly N frames, then pause.',
							},
							{
								command: `playtest shot ${id}`,
								description: 'Capture the current frozen frame.',
							},
							{
								command: `playtest stop ${id}`,
								description: 'Tear the session down.',
							},
						],
					},
				},
			);
		},
	});

	// --- playtest input <id> <buttons> ----------------------------------------
	playtest.command('input', {
		description:
			'Inject held buttons for the upcoming steps of a live session. Buttons are names (left/right/up/down/o/x, or l/r/u/d), space- or comma-separated; an empty string releases all.',
		args: z.object({
			id: z.string().describe('The session id (from `playtest start`).'),
			buttons: z
				.string()
				.default('')
				.describe('Held buttons, e.g. "right o". Empty = release all.'),
		}),
		env: PLAYTEST_ENV,
		output: SESSION_OUTPUT,
		examples: [
			{description: 'Hold Right + O', args: {id: 'run1', buttons: 'right o'}},
			{description: 'Release all', args: {id: 'run1', buttons: ''}},
		],
		async run({args, error, ok}) {
			let held: number;
			try {
				held = parseButtons(args.buttons);
			} catch (e) {
				if (e instanceof DriveError) {
					return error({code: e.code, message: e.message, exitCode: 1});
				}
				throw e;
			}
			return sendVerb(args.id, {verb: 'input', held}, error, ok);
		},
	});

	// --- playtest step <id> --frames N ----------------------------------------
	playtest.command('step', {
		description:
			'Advance a live session EXACTLY N frames then pause (deterministic via the ACK handshake). The game stays paused on a settled frame between steps.',
		args: z.object({
			id: z.string().describe('The session id (from `playtest start`).'),
		}),
		options: z.object({
			frames: z
				.number()
				.int()
				.positive()
				.default(1)
				.describe('The exact number of frames to advance (default 1).'),
		}),
		env: PLAYTEST_ENV,
		output: SESSION_OUTPUT,
		examples: [
			{description: 'Advance one frame', args: {id: 'run1'}},
			{
				description: 'Advance 30 frames',
				args: {id: 'run1'},
				options: {frames: 30},
			},
		],
		async run({args, options, error, ok}) {
			return sendVerb(
				args.id,
				{verb: 'step', frames: options.frames},
				error,
				ok,
			);
		},
	});

	// --- playtest shot <id> ----------------------------------------------------
	playtest.command('shot', {
		description:
			'Capture the current (paused, frozen) frame of a live session as a PNG and return its path.',
		args: z.object({
			id: z.string().describe('The session id (from `playtest start`).'),
		}),
		env: PLAYTEST_ENV,
		output: SESSION_OUTPUT,
		examples: [
			{description: 'Screenshot the current frame', args: {id: 'run1'}},
		],
		async run({args, error, ok}) {
			return sendVerb(args.id, {verb: 'shot'}, error, ok);
		},
	});

	// --- playtest status <id> --------------------------------------------------
	playtest.command('status', {
		description:
			'Report a live session: whether it is alive (game paused, ready) and its frame count.',
		args: z.object({
			id: z.string().describe('The session id (from `playtest start`).'),
		}),
		env: PLAYTEST_ENV,
		output: SESSION_OUTPUT,
		examples: [{description: 'Check a session', args: {id: 'run1'}}],
		async run({args, error, ok}) {
			return sendVerb(args.id, {verb: 'status'}, error, ok);
		},
	});

	// --- playtest stop <id> ----------------------------------------------------
	playtest.command('stop', {
		description:
			'Tear down a live session: quit its PICO-8 and reap its dir. Idempotent; safe on an already-dead session.',
		args: z.object({
			id: z.string().describe('The session id (from `playtest start`).'),
		}),
		env: PLAYTEST_ENV,
		output: SESSION_OUTPUT,
		examples: [{description: 'Stop a session', args: {id: 'run1'}}],
		async run({args, error, ok}) {
			const registry = new SessionRegistry();
			let paths;
			try {
				paths = registry.resolve(args.id);
			} catch (e) {
				return error({
					code: 'playtest-session-id-invalid',
					message: e instanceof Error ? e.message : String(e),
					exitCode: 1,
				});
			}
			// A stop on a session with no live daemon is a no-op success (idempotent):
			// clean up any leftover dir and report it gone.
			if (!sessionExists(paths)) {
				registry.remove(args.id);
				return ok({id: args.id, frame: 0, alive: false});
			}
			const res = await sendVerb(args.id, {verb: 'stop'}, error, ok);
			// The daemon reaps its own dir on teardown; sweep any residue.
			registry.remove(args.id);
			return res;
		},
	});
}

/**
 * Polls for the daemon becoming READY (its socket appears) or reporting PICO-8
 * ABSENT (its marker file appears), or a timeout. This is how `start` turns the
 * detached daemon's async startup into a synchronous structured result.
 */
async function waitForReady(
	paths: {socket: string; dir: string},
	timeoutMs: number,
): Promise<'ready' | 'absent' | 'timeout'> {
	const marker = join(paths.dir, PICO8_NOT_FOUND_MARKER);
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (existsSync(marker)) return 'absent';
		if (existsSync(paths.socket)) return 'ready';
		await sleep(START_POLL_MS);
	}
	return 'timeout';
}

/**
 * Sends one verb to a session daemon and maps its {@link SessionResponse} onto the
 * command's ok/error. A connection failure (no daemon at that id) is the
 * structured `playtest-session-not-found`; a daemon error (a lost ack, a dead
 * process) is surfaced with its structured code. Never a hang.
 */
async function sendVerb<R>(
	id: string,
	request: SessionRequest,
	error: (e: {code: string; message: string; exitCode: number}) => R,
	ok: (value: SessionResponseValue) => R,
): Promise<R> {
	const registry = new SessionRegistry();
	let paths;
	try {
		paths = registry.resolve(id);
	} catch (e) {
		return error({
			code: 'playtest-session-id-invalid',
			message: e instanceof Error ? e.message : String(e),
			exitCode: 1,
		});
	}
	if (!sessionExists(paths)) {
		return error({
			code: 'playtest-session-not-found',
			message: `no live session "${id}" (start one with \`playtest start\`)`,
			exitCode: 1,
		});
	}

	let response: SessionResponse;
	try {
		response = await new SessionClient(paths.socket).send(request);
	} catch (e) {
		return error({
			code: 'playtest-session-not-found',
			message: `could not reach session "${id}": ${e instanceof Error ? e.message : String(e)}`,
			exitCode: 1,
		});
	}

	if (!response.ok) {
		return error({
			code: response.code,
			message: response.message,
			exitCode: 1,
		});
	}
	return ok(response.value);
}
