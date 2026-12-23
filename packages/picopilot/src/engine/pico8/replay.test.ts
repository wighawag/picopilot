import {describe, expect, it} from 'vitest';
import {DriveError, GENERIC_INPUT, parseInputScript} from './drive.js';
import {
	cartContentHash,
	formatInputScript,
	parseReplay,
	type Replay,
	ReplayError,
	selfContainedCart,
	serializeReplay,
} from './replay.js';

const REPLAY: Replay = {
	tool: '1.2.3',
	cart: {path: '../main.p8', sha256: 'a'.repeat(64)},
	input: '3:o, 18-22:x',
	frames: 40,
	shotFrames: [12, 22],
	seed: 7,
	result: {
		exitReason: 'sentinel',
		shots: [{frame: 12, file: 'shots/play0.png'}],
	},
};

function codeOf(fn: () => unknown): string | undefined {
	try {
		fn();
	} catch (e) {
		if (e instanceof ReplayError) return e.code;
		throw e;
	}
	return undefined;
}

/** The artifact text with some top-level fields replaced. */
function edited(changes: Record<string, unknown>): string {
	return JSON.stringify({...JSON.parse(serializeReplay(REPLAY)), ...changes});
}

describe('formatInputScript', () => {
	it('is the inverse of parseInputScript', () => {
		for (const presses of [
			GENERIC_INPUT,
			[],
			parseInputScript('0:0,1:1,2:2,3:3,4-9:4,5:5'),
		]) {
			expect(parseInputScript(formatInputScript(presses))).toEqual(presses);
		}
	});

	it('writes button names, holds as windows, and bare buttons at frame 0', () => {
		expect(formatInputScript(parseInputScript('3:4, 18-22:1'))).toBe(
			'3:o, 18-22:right',
		);
		expect(formatInputScript(parseInputScript('z'))).toBe('0:o');
	});
});

describe('replay artifact', () => {
	it('round-trips, seeded and unseeded', () => {
		expect(parseReplay(serializeReplay(REPLAY))).toEqual(REPLAY);
		const unseeded = {...REPLAY, seed: null, input: ''};
		expect(parseReplay(serializeReplay(unseeded))).toEqual(unseeded);
	});

	it('still reads version 1', () => {
		expect(parseReplay(edited({version: 1}))).toEqual(REPLAY);
	});

	it('refuses another version, naming the picopilot that wrote it', () => {
		const text = edited({version: 3, tool: '9.9.9'});
		expect(codeOf(() => parseReplay(text))).toBe(
			'playtest-replay-version-unsupported',
		);
		expect(() => parseReplay(text)).toThrow('9.9.9');
	});

	it.each([
		['not JSON', 'nope'],
		['another JSON file', '{"steps": 3}'],
		['a bad timeline', edited({input: '3:9'})],
		['no frames', edited({frames: 0})],
		['a negative shot frame', edited({shotFrames: [-2]})],
		['a missing seed', edited({seed: undefined})],
		['a bad cart hash', edited({cart: {path: 'a.p8', sha256: 'x'}})],
		['a bad result', edited({result: {exitReason: 'won', shots: []}})],
	])('refuses %s as invalid', (_name, text) => {
		expect(codeOf(() => parseReplay(text))).toBe('playtest-replay-invalid');
		expect(() => parseReplay(text)).not.toThrow(DriveError);
	});
});

describe('cartContentHash', () => {
	const cart = (rest: string) =>
		`pico-8 cartridge // http://www.pico-8.com\nversion 42\n${rest}`;
	const scaffold = cart('__lua__\n#include main.lua\n');

	it('changes when an included file changes', () => {
		const a = cartContentHash(scaffold, () => 'x=1');
		expect(cartContentHash(scaffold, () => 'x=1')).toBe(a);
		expect(cartContentHash(scaffold, () => 'x=2')).not.toBe(a);
	});

	it('is the same for the self-contained copy, which needs no includes', () => {
		for (const lua of ['x=1', 'x=1\n', 'x=1\n\n']) {
			const text = `${scaffold}__gfx__\n0011\n`;
			const copy = selfContainedCart(text, () => lua);
			expect(copy).not.toContain('#include');
			expect(cartContentHash(copy)).toBe(cartContentHash(text, () => lua));
		}
	});

	it('changes when the sprites change, but not when a label is baked in', () => {
		const lua = '__lua__\nx=1\n';
		const base = cartContentHash(cart(`${lua}__gfx__\n0011\n`));
		expect(cartContentHash(cart(`${lua}__gfx__\n0022\n`))).not.toBe(base);
		expect(
			cartContentHash(cart(`${lua}__gfx__\n0011\n__label__\n7777\n`)),
		).toBe(base);
	});
});
