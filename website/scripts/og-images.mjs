#!/usr/bin/env node
/**
 * Post-build step: write a landscape share card (`og.png`, 1200x630, the 1.91:1
 * size X/Twitter `summary_large_image`, Facebook, Discord and LinkedIn all want)
 * next to every showcased game's `label.png` in `build/games/**`.
 *
 * The card puts the label (PICO-8's title card, 128x128 or an integer multiple)
 * on the left at 512x512 with nearest-neighbour sampling so the pixel art stays
 * crisp, and on the right the game's title, its context (jam theme + time
 * budget, or "directed build", from `meta.json`; the author is not shown) and the picopilot brand,
 * in a PICO-8-style pixel font and palette. The image works on its own too (X
 * shows no title under a large card), so it doubles as a postable image; the game
 * page links it for download. Zero dependencies (node:zlib only); the output lives
 * in build/, never in the source tree.
 */
import {readFile, writeFile, readdir} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join, resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import zlib from 'node:zlib';

const buildGames = resolve(
	dirname(fileURLToPath(import.meta.url)),
	'../build/games',
);

function decodePng(buf) {
	let pos = 8;
	let width, height, bitDepth, colorType, interlace;
	let palette = null;
	const idat = [];
	while (pos < buf.length) {
		const len = buf.readUInt32BE(pos);
		const type = buf.toString('latin1', pos + 4, pos + 8);
		const data = buf.subarray(pos + 8, pos + 8 + len);
		pos += 12 + len;
		if (type === 'IHDR') {
			width = data.readUInt32BE(0);
			height = data.readUInt32BE(4);
			bitDepth = data[8];
			colorType = data[9];
			interlace = data[12];
		} else if (type === 'PLTE') palette = data;
		else if (type === 'IDAT') idat.push(data);
		else if (type === 'IEND') break;
	}
	if (bitDepth !== 8 || interlace !== 0) {
		throw new Error(
			`unsupported PNG (bit depth ${bitDepth}, interlace ${interlace})`,
		);
	}
	const bpp = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[colorType];
	if (!bpp) throw new Error(`unsupported PNG color type ${colorType}`);
	const raw = zlib.inflateSync(Buffer.concat(idat));
	const stride = width * bpp;
	const rgb = Buffer.alloc(width * height * 3);
	let prev = Buffer.alloc(stride);
	for (let y = 0; y < height; y++) {
		const filter = raw[y * (stride + 1)];
		const line = Buffer.from(
			raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)),
		);
		for (let x = 0; x < stride; x++) {
			const a = x >= bpp ? line[x - bpp] : 0;
			const b = prev[x];
			const c = x >= bpp ? prev[x - bpp] : 0;
			let p = 0;
			if (filter === 1) p = a;
			else if (filter === 2) p = b;
			else if (filter === 3) p = (a + b) >> 1;
			else if (filter === 4) {
				const pa = Math.abs(b - c);
				const pb = Math.abs(a - c);
				const pc = Math.abs(a + b - 2 * c);
				p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
			}
			line[x] = (line[x] + p) & 255;
		}
		prev = line;
		for (let x = 0; x < width; x++) {
			const o = (y * width + x) * 3;
			if (colorType === 3) {
				palette.copy(rgb, o, line[x] * 3, line[x] * 3 + 3);
			} else if (colorType === 0 || colorType === 4) {
				rgb[o] = rgb[o + 1] = rgb[o + 2] = line[x * bpp];
			} else {
				line.copy(rgb, o, x * bpp, x * bpp + 3);
			}
		}
	}
	return {width, height, rgb};
}

const crcTable = Array.from({length: 256}, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});
function crc32(buf) {
	let c = 0xffffffff;
	for (const byte of buf) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
	const head = Buffer.alloc(8);
	head.writeUInt32BE(data.length, 0);
	head.write(type, 4, 'latin1');
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
	return Buffer.concat([head, data, crc]);
}
function encodePng(width, height, rgb) {
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(width, 0);
	ihdr.writeUInt32BE(height, 4);
	ihdr[8] = 8;
	ihdr[9] = 2;
	const raw = Buffer.alloc(height * (width * 3 + 1));
	for (let y = 0; y < height; y++) {
		rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
	}
	return Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk('IHDR', ihdr),
		chunk('IDAT', zlib.deflateSync(raw, {level: 9})),
		chunk('IEND', Buffer.alloc(0)),
	]);
}

// --- A tiny RGB canvas: fill, nearest-neighbour blit, PICO-8-style pixel text. ---

/** PICO-8 palette entries used by the card. */
const C = {
	black: [0, 0, 0],
	darkBlue: [29, 43, 83],
	darkGrey: [95, 87, 79],
	lightGrey: [194, 195, 199],
	white: [255, 241, 232],
	pink: [255, 119, 168],
	blue: [41, 173, 255],
};

function canvas(width, height, color) {
	const rgb = Buffer.alloc(width * height * 3);
	for (let i = 0; i < width * height; i++) rgb.set(color, i * 3);
	return {width, height, rgb};
}

function fillRect(dst, x0, y0, w, h, color) {
	for (let y = Math.max(0, y0); y < Math.min(dst.height, y0 + h); y++) {
		for (let x = Math.max(0, x0); x < Math.min(dst.width, x0 + w); x++) {
			dst.rgb.set(color, (y * dst.width + x) * 3);
		}
	}
}

/** Draw `img` into the dw x dh box at (dx, dy), nearest-neighbour, sampling pixel centres. */
function drawImage(dst, img, dx, dy, dw, dh) {
	for (let y = 0; y < dh; y++) {
		const sy = Math.floor(((y + 0.5) * img.height) / dh);
		for (let x = 0; x < dw; x++) {
			const sx = Math.floor(((x + 0.5) * img.width) / dw);
			const s = (sy * img.width + sx) * 3;
			img.rgb.copy(dst.rgb, ((dy + y) * dst.width + dx + x) * 3, s, s + 3);
		}
	}
}

/**
 * A 3x5 caps font in the spirit of PICO-8's own (each glyph: 5 rows of 3 bits,
 * MSB = left column). Lowercase is drawn as caps, like PICO-8 does; unknown
 * characters render as a blank cell.
 */
const FONT = {
	A: [7, 5, 7, 5, 5],
	B: [7, 5, 6, 5, 7],
	C: [3, 4, 4, 4, 3],
	D: [6, 5, 5, 5, 7],
	E: [7, 4, 6, 4, 7],
	F: [7, 4, 6, 4, 4],
	G: [3, 4, 4, 5, 7],
	H: [5, 5, 7, 5, 5],
	I: [7, 2, 2, 2, 7],
	J: [7, 2, 2, 2, 6],
	K: [5, 5, 6, 5, 5],
	L: [4, 4, 4, 4, 7],
	M: [7, 7, 5, 5, 5],
	N: [6, 5, 5, 5, 5],
	O: [3, 5, 5, 5, 6],
	P: [7, 5, 7, 4, 4],
	Q: [2, 5, 5, 6, 3],
	R: [7, 5, 6, 5, 5],
	S: [3, 4, 7, 1, 6],
	T: [7, 2, 2, 2, 2],
	U: [5, 5, 5, 5, 3],
	V: [5, 5, 5, 7, 2],
	W: [5, 5, 5, 7, 7],
	X: [5, 5, 2, 5, 5],
	Y: [5, 5, 7, 1, 7],
	Z: [7, 1, 2, 4, 7],
	0: [7, 5, 5, 5, 7],
	1: [6, 2, 2, 2, 7],
	2: [7, 1, 7, 4, 7],
	3: [7, 1, 3, 1, 7],
	4: [5, 5, 7, 1, 1],
	5: [7, 4, 7, 1, 7],
	6: [4, 4, 7, 5, 7],
	7: [7, 1, 1, 1, 1],
	8: [7, 5, 7, 5, 7],
	9: [7, 5, 7, 1, 1],
	' ': [0, 0, 0, 0, 0],
	'.': [0, 0, 0, 0, 2],
	',': [0, 0, 0, 2, 4],
	'-': [0, 0, 7, 0, 0],
	'!': [2, 2, 2, 0, 2],
	'?': [7, 1, 3, 0, 2],
	':': [0, 2, 0, 2, 0],
	"'": [2, 4, 0, 0, 0],
	'/': [1, 1, 2, 4, 4],
	'&': [6, 6, 3, 5, 7],
	'+': [0, 2, 7, 2, 0],
	'(': [2, 4, 4, 4, 2],
	')': [2, 1, 1, 1, 2],
};
/** Each glyph occupies a 4x6 cell (3x5 + 1px spacing), like PICO-8. */
const textWidth = (str, scale) => Math.max(0, str.length * 4 - 1) * scale;

function drawText(dst, str, x, y, scale, color, shadow) {
	if (shadow) {
		const d = Math.max(2, Math.round(scale / 3));
		drawText(dst, str, x + d, y + d, scale, shadow);
	}
	for (const [i, ch] of [...str.toUpperCase()].entries()) {
		const rows = FONT[ch] ?? FONT[' '];
		for (let r = 0; r < 5; r++) {
			for (let c = 0; c < 3; c++) {
				if (rows[r] & (4 >> c)) {
					fillRect(
						dst,
						x + (i * 4 + c) * scale,
						y + r * scale,
						scale,
						scale,
						color,
					);
				}
			}
		}
	}
}

/** Greedy word wrap to lines of at most `maxChars` characters. */
function wrap(str, maxChars) {
	const lines = [];
	let line = '';
	for (const word of str.split(/\s+/).filter(Boolean)) {
		const next = line ? `${line} ${word}` : word;
		if (next.length <= maxChars || !line) line = next;
		else {
			lines.push(line);
			line = word;
		}
	}
	if (line) lines.push(line);
	return lines;
}

/**
 * Fit `str` into `width` px: the fewest lines (up to maxLines) that allow a
 * scale of at least minScale, at the biggest such scale (<= maxScale). Falls
 * back to whatever scale wraps it into maxLines.
 */
function fitText(str, width, {maxScale, minScale, maxLines}) {
	const at = (scale) => {
		const maxChars = Math.floor((width / scale + 1) / 4);
		const lines = wrap(str, maxChars);
		return lines.every((l) => l.length <= maxChars) ? lines : undefined;
	};
	for (let n = 1; n <= maxLines; n++) {
		for (let scale = maxScale; scale >= minScale; scale--) {
			const lines = at(scale);
			if (lines && lines.length <= n) return {scale, lines};
		}
	}
	for (let scale = minScale - 1; scale > 1; scale--) {
		const lines = at(scale);
		if (lines && lines.length <= maxLines) return {scale, lines};
	}
	return {scale: 1, lines: wrap(str, Math.floor((width + 1) / 4))};
}

// --- The card. ---

const W = 1200;
const H = 630;
const PAD = 59; // (630 - 512) / 2: the 4x label sits vertically centred.
const LABEL = 512;

/**
 * Lay out the 1200x630 card: the label (4x, framed like a console screen) on
 * the left; on the right the title, a context line (jam theme + time budget, or
 * the directed-build credit) and the picopilot brand at the bottom.
 */
function renderCard({label, meta, logo}) {
	const card = canvas(W, H, C.black);
	const frame = 12;
	fillRect(
		card,
		PAD - frame,
		PAD - frame,
		LABEL + 2 * frame,
		LABEL + 2 * frame,
		C.darkBlue,
	);
	drawImage(card, label, PAD, PAD, LABEL, LABEL);

	const x = PAD + LABEL + frame + 48;
	const width = W - PAD - x;
	let y = PAD + 8;

	const title = fitText(meta.title ?? '', width, {
		maxScale: 12,
		minScale: 9,
		maxLines: 3,
	});
	for (const line of title.lines) {
		drawText(card, line, x, y, title.scale, C.white, C.darkBlue);
		y += 7 * title.scale;
	}
	y += 3 * title.scale;

	const context =
		meta.track === 'directed'
			? [['directed build', C.blue]]
			: [
					[meta.theme ? `${meta.theme} jam` : 'game jam', C.blue],
					[meta.runtime ? `made in ${meta.runtime}` : '', C.lightGrey],
				];
	const small = 5;
	for (const [text, color] of context) {
		for (const line of wrap(text, Math.floor((width / small + 1) / 4))) {
			drawText(card, line, x, y, small, color);
			y += 8 * small;
		}
	}

	// Brand, bottom-aligned with the label's frame.
	const logoSize = 96;
	const by = PAD + LABEL - logoSize;
	if (logo) drawImage(card, logo, x, by, logoSize, logoSize);
	const bx = logo ? x + logoSize + 24 : x;
	drawText(card, 'made with', bx, by + 18, 4, C.lightGrey);
	drawText(card, 'picopilot', bx, by + 18 + 36, 6, C.pink, C.darkBlue);
	return card;
}

async function* labels(dir) {
	for (const entry of await readdir(dir, {withFileTypes: true})) {
		const p = join(dir, entry.name);
		if (entry.isDirectory()) yield* labels(p);
		else if (entry.name === 'label.png') yield p;
	}
}

if (!existsSync(buildGames)) {
	console.log('[og] no build/games folder, nothing to do');
	process.exit(0);
}
const logoPath = resolve(buildGames, '../../../brand/logo-render.png');
const logo = existsSync(logoPath)
	? decodePng(await readFile(logoPath))
	: undefined;
let n = 0;
for await (const labelPath of labels(buildGames)) {
	const dir = dirname(labelPath);
	const metaPath = join(dir, 'meta.json');
	const meta = existsSync(metaPath)
		? JSON.parse(await readFile(metaPath, 'utf8'))
		: {};
	const card = renderCard({
		label: decodePng(await readFile(labelPath)),
		meta,
		logo,
	});
	await writeFile(
		join(dir, 'og.png'),
		encodePng(card.width, card.height, card.rgb),
	);
	n++;
}
console.log(`[og] wrote ${n} preview card(s) (${W}x${H})`);
