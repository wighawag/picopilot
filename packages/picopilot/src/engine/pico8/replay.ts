/**
 * The REPLAY artifact (ADR-0021): the versioned `replay.json` that records what a
 * `playtest run` played, so the run can be inspected and driven again later. Pure
 * (values in -> text out, and back), so the format is unit-tested by round-trip
 * without PICO-8.
 *
 * It records the EFFECTIVE run, never "the default was used": the generic input,
 * the frame count and the shot frames are written out, so a later picopilot with
 * different defaults still replays the same run.
 */

import {createHash} from 'node:crypto';
import {Cart} from '../cart/index.js';
import {
	BUTTON_BITS,
	DriveError,
	parseInputScript,
	resolveIncludes,
	type ScriptedPress,
} from './drive.js';

/** The file name of the artifact inside a `--record` dir. */
export const REPLAY_FILE = 'replay.json';

/**
 * The played cart, kept beside the artifact with its `#include`s inlined, so a
 * recording still plays after the game has moved on.
 */
export const REPLAY_CART_FILE = 'replay.p8';

/** Tells a replay artifact from any other JSON file. */
export const REPLAY_FORMAT = 'picopilot-replay';

/** The artifact version this picopilot writes. */
export const REPLAY_VERSION = 2;

/**
 * The versions this picopilot reads. Version 2 has the shape of version 1; it
 * allows shot frame -1 (before the first frame) and repeated shot frames, which
 * a live session can produce.
 */
const READABLE_VERSIONS: readonly unknown[] = [1, REPLAY_VERSION];

/** One screenshot the recorded run took. */
export interface ReplayShot {
	/** The 0-based driven frame it shows (-1: before the first one). */
	readonly frame: number;
	/** Its path, relative to the artifact's dir, with `/` separators. */
	readonly file: string;
}

/** A recorded playtest run. */
export interface Replay {
	/** The picopilot version that recorded it. */
	readonly tool: string;
	readonly cart: {
		/** Where the cart came from, relative to the artifact's dir, with `/` separators. */
		readonly path: string;
		/** {@link cartContentHash} of the cart that was played. */
		readonly sha256: string;
	};
	/** The input timeline, in the `--input` grammar ("" = no input). */
	readonly input: string;
	/** How many frames the cart was driven for. */
	readonly frames: number;
	/** The frames the run screenshotted. */
	readonly shotFrames: readonly number[];
	/** The injected `srand` seed, or `null` when the run was not seeded. */
	readonly seed: number | null;
	/** What the recorded run produced, to compare a replay against. */
	readonly result: {
		readonly exitReason: 'sentinel' | 'timeout' | 'exit';
		readonly shots: readonly ReplayShot[];
	};
}

/** Why an artifact could not be read. */
export type ReplayErrorCode =
	/** Not a replay artifact, or a damaged one. */
	| 'playtest-replay-invalid'
	/** A replay artifact of a version this picopilot does not read. */
	| 'playtest-replay-version-unsupported';

/** A structured artifact-read failure. */
export class ReplayError extends Error {
	readonly code: ReplayErrorCode;
	constructor(code: ReplayErrorCode, message: string) {
		super(message);
		this.name = 'ReplayError';
		this.code = code;
	}
}

const BIT_NAMES: ReadonlyMap<number, string> = new Map(
	Object.entries(BUTTON_BITS).map(([name, bit]) => [bit, name]),
);

/**
 * Writes presses back in the `--input` timeline grammar: the inverse of
 * {@link parseInputScript}, so the recorded timeline can be read, edited by hand,
 * or pasted into `playtest run --input`.
 */
export function formatInputScript(presses: readonly ScriptedPress[]): string {
	return presses
		.map(({from, to, bit}) => {
			const window = from === to ? `${from}` : `${from}-${to}`;
			return `${window}:${BIT_NAMES.get(bit) ?? bit}`;
		})
		.join(', ');
}

/**
 * The SHA-256 of what a cart PLAYS: its text with every `#include` inlined and
 * its `__label__` left out. picopilot's scaffold cart is a single
 * `#include main.lua`, so hashing the `.p8` file alone would miss almost every
 * edit to the game. The label is only a picture, and baking one at export time
 * must not make a recording look stale.
 *
 * @throws {CartParseError} the text is not a cart.
 */
export function cartContentHash(
	cartText: string,
	readInclude?: (includePath: string) => string | undefined,
): string {
	const cart = Cart.parse(cartText);
	const hash = createHash('sha256');
	for (const name of cart.sectionNames()) {
		if (name === 'label') continue;
		const body = cart.getSection(name) ?? '';
		const text = name === 'lua' ? resolveIncludes(body, readInclude) : body;
		hash.update(`__${name}__\n${text}\n`);
	}
	return hash.digest('hex');
}

/**
 * The self-contained copy of a cart: every `#include` inlined, the rest verbatim.
 * It has the same {@link cartContentHash} as the cart it was made from.
 *
 * @throws {CartParseError} the text is not a cart.
 */
export function selfContainedCart(
	cartText: string,
	readInclude?: (includePath: string) => string | undefined,
): string {
	const cart = Cart.parse(cartText);
	const lua = cart.getSection('lua');
	if (lua !== undefined) {
		cart.setSection('lua', resolveIncludes(lua, readInclude));
	}
	return cart.serialize();
}

/** Serialises a replay to the text of its `replay.json`. */
export function serializeReplay(replay: Replay): string {
	const {tool, cart, input, frames, shotFrames, seed, result} = replay;
	return (
		JSON.stringify(
			{
				format: REPLAY_FORMAT,
				version: REPLAY_VERSION,
				tool,
				cart,
				input,
				frames,
				shotFrames,
				seed,
				result,
			},
			null,
			'\t',
		) + '\n'
	);
}

/**
 * Reads the text of a `replay.json`, checking every field.
 *
 * @throws {ReplayError} not a replay artifact, a damaged one, or one of another
 *   version.
 */
export function parseReplay(text: string): Replay {
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch (e) {
		throw invalid(`not JSON (${e instanceof Error ? e.message : String(e)})`);
	}
	if (!isRecord(raw) || raw.format !== REPLAY_FORMAT) {
		throw invalid(`"format" is not "${REPLAY_FORMAT}"`);
	}
	if (!READABLE_VERSIONS.includes(raw.version)) {
		throw new ReplayError(
			'playtest-replay-version-unsupported',
			`this replay is version ${JSON.stringify(raw.version)} (recorded by picopilot ${String(raw.tool)}); this picopilot reads versions ${READABLE_VERSIONS.join(' and ')}`,
		);
	}

	const {tool, cart, input, frames, shotFrames, seed, result} = raw;
	if (typeof tool !== 'string') throw invalid('"tool" is not a string');
	if (
		!isRecord(cart) ||
		typeof cart.path !== 'string' ||
		typeof cart.sha256 !== 'string' ||
		!/^[0-9a-f]{64}$/.test(cart.sha256)
	) {
		throw invalid('"cart" needs a "path" and a hex "sha256"');
	}
	if (typeof input !== 'string') throw invalid('"input" is not a string');
	try {
		parseInputScript(input);
	} catch (e) {
		if (e instanceof DriveError) throw invalid(`"input": ${e.message}`);
		throw e;
	}
	if (!isFrame(frames) || frames === 0) {
		throw invalid('"frames" is not a positive integer');
	}
	if (!Array.isArray(shotFrames) || !shotFrames.every(isShotFrame)) {
		throw invalid('"shotFrames" is not a list of frame numbers');
	}
	if (seed !== null && !Number.isSafeInteger(seed)) {
		throw invalid('"seed" is neither an integer nor null');
	}
	if (
		!isRecord(result) ||
		!isExitReason(result.exitReason) ||
		!Array.isArray(result.shots) ||
		!result.shots.every(isShot)
	) {
		throw invalid('"result" needs an "exitReason" and a list of "shots"');
	}

	return {
		tool,
		cart: {path: cart.path, sha256: cart.sha256},
		input,
		frames,
		shotFrames,
		seed: seed as number | null,
		result: {
			exitReason: result.exitReason,
			shots: result.shots.map(({frame, file}) => ({frame, file})),
		},
	};
}

function invalid(why: string): ReplayError {
	return new ReplayError(
		'playtest-replay-invalid',
		`not a valid picopilot replay: ${why}`,
	);
}

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isFrame(v: unknown): v is number {
	return Number.isSafeInteger(v) && (v as number) >= 0;
}

function isShotFrame(v: unknown): v is number {
	return v === -1 || isFrame(v);
}

function isExitReason(v: unknown): v is Replay['result']['exitReason'] {
	return v === 'sentinel' || v === 'timeout' || v === 'exit';
}

function isShot(v: unknown): v is ReplayShot {
	return isRecord(v) && isShotFrame(v.frame) && typeof v.file === 'string';
}
