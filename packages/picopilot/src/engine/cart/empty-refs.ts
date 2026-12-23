import {readSfxRows} from '../audio/section.js';
import type {Cart} from './cart.js';
import {GfxSheet, SPRITES_PER_ROW} from './gfx.js';

/** A `spr`/`sfx`/`music` call whose literal target has nothing in it. */
export interface EmptyReference {
	kind: 'sprite' | 'sfx' | 'music';
	index: number;
	/** What the player gets, and the command that fixes it. */
	message: string;
}

/**
 * Finds calls that draw an EMPTY sprite or play a SILENT sfx / music pattern:
 * legal PICO-8, so nothing errors, and a model that can neither see nor hear the
 * game does not notice (a refused `sfx from-mml` leaves exactly this behind).
 *
 * Static, so it only judges what it can know: calls with literal numbers, in a
 * cart that does not fill the memory in question at runtime. `lua` must have its
 * includes resolved.
 */
export function findEmptyReferences(cart: Cart, lua: string): EmptyReference[] {
	const code = stripCommentsAndStrings(lua);
	// The bare names, not calls: `sset` and friends are also passed around.
	if (/(?<!\.)\b(poke[24]?|memcpy|memset|reload)\b/.test(code)) return [];

	const found: EmptyReference[] = [];
	const sfxRows = readSfxRows(cart);
	const silent = (slot: number) => isSilentSfx(sfxRows[slot]);

	if (!/\bsset\b/.test(code)) {
		const sheet = GfxSheet.fromBody(cart.getSection('gfx'));
		const seen = new Set<number>();
		for (const args of literalCalls(code, 'spr')) {
			const n = args[0] as number;
			const w = args.length > 3 ? args[3] : 1;
			const h = args.length > 4 ? args[4] : 1;
			if (n > 255 || seen.has(n) || w === undefined || h === undefined)
				continue;
			if (!isBlankBlock(sheet, n, Math.ceil(w), Math.ceil(h))) continue;
			seen.add(n);
			found.push({
				kind: 'sprite',
				index: n,
				message: `spr(${n}) draws an empty sprite, so it is invisible. Draw it with \`picopilot gfx set ${n}\`.`,
			});
		}
	}
	for (const n of firstArgs(code, 'sfx')) {
		if (n > 63 || !silent(n)) continue;
		found.push({
			kind: 'sfx',
			index: n,
			message: `sfx(${n}) plays an empty slot, so it is silent. Write it with \`picopilot sfx from-mml ${n} "<mml>"\`, and check that command was not refused.`,
		});
	}
	const patterns = (cart.getSection('music') ?? '')
		.split(/\r?\n/)
		.filter((line) => line.length > 0);
	for (const n of firstArgs(code, 'music')) {
		if (n > 63 || !isSilentPattern(patterns[n], silent)) continue;
		found.push({
			kind: 'music',
			index: n,
			message: `music(${n}) starts on a pattern with no sound. Write it with \`picopilot music from-score\`.`,
		});
	}
	return found;
}

/** Strings first, so a `--` or `//` inside one is not taken for a comment. */
function stripCommentsAndStrings(lua: string): string {
	return lua.replace(
		/--\[(=*)\[[\s\S]*?\]\1\]|\[(=*)\[[\s\S]*?\]\2\]|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|--[^\n]*|\/\/[^\n]*/g,
		(m) => (m.startsWith('--') || m.startsWith('//') ? ' ' : '""'),
	);
}

/**
 * The arguments of each `name(...)` call whose FIRST argument is a literal
 * number; a later argument that is not one is `undefined`.
 */
function* literalCalls(
	code: string,
	name: string,
): Generator<(number | undefined)[]> {
	const re = new RegExp(`(?<![\\w.:])${name}\\s*\\(`, 'g');
	for (const m of code.matchAll(re)) {
		// `function sfx() end` defines it, it does not call it.
		if (/\bfunction\s+$/.test(code.slice(0, m.index).slice(-20))) continue;
		const args = [''];
		let depth = 1;
		for (let i = m.index + m[0].length; i < code.length; i++) {
			const c = code[i] as string;
			if ('([{'.includes(c)) depth++;
			else if (')]}'.includes(c) && --depth === 0) break;
			if (c === ',' && depth === 1) args.push('');
			else args[args.length - 1] += c;
		}
		const numbers = args.map((a) =>
			/^\s*\d+(\.\d+)?\s*$/.test(a) ? Number(a) : undefined,
		);
		if (numbers[0] !== undefined && Number.isInteger(numbers[0])) yield numbers;
	}
}

function firstArgs(code: string, name: string): Set<number> {
	return new Set([...literalCalls(code, name)].map((a) => a[0] as number));
}

function isBlankBlock(
	sheet: GfxSheet,
	n: number,
	w: number,
	h: number,
): boolean {
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) {
			const tile = n + y * SPRITES_PER_ROW + x;
			if (tile > 255 || (n % SPRITES_PER_ROW) + x >= SPRITES_PER_ROW) continue;
			if (sheet.getSprite(tile).some((row) => row.some((c) => c !== 0)))
				return false;
		}
	return true;
}

/** Silent when no note has a volume: 8 header digits, then 5 per note (`ppwve`). */
function isSilentSfx(row: string | undefined): boolean {
	if (row === undefined) return true;
	for (let i = 8 + 3; i < row.length; i += 5) if (row[i] !== '0') return false;
	return true;
}

/** `FF aabbccdd`: a channel byte with bit 6 set is off. */
function isSilentPattern(
	line: string | undefined,
	silent: (slot: number) => boolean,
): boolean {
	const channels = /^[0-9a-f]{2} ([0-9a-f]{8})/i.exec(line ?? '')?.[1];
	if (channels === undefined) return true;
	return [0, 2, 4, 6].every((i) => {
		const byte = Number.parseInt(channels.slice(i, i + 2), 16);
		return (byte & 0x40) !== 0 || silent(byte & 0x3f);
	});
}
