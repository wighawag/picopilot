// Plays every field in the REAL cart, through picopilot, with inputs found in the
// simulator: a solver path for the puzzles, a planner run for the dog fields.
// usage: node check.mjs [n...]   (needs PICO-8). Prints par suggestions too.
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {play} from './bot.mjs';
import {levels} from './sim.mjs';
import {solve} from './solve.mjs';

const here = fileURLToPath(new URL('..', import.meta.url));
const bin = join(here, '../../../packages/picopilot/dist/bin.js');
const L = levels();
const NAMES = ['left', 'right', 'up', 'down', 'o'];

/** A cart that starts field n at once and says how it ended. */
function probe(dir, n) {
	const lua =
		readFileSync(join(here, 'main.lua'), 'utf8') +
		`
_i=_init function _init() _i() load_lv(${n}) mode="play" end
_u=_update function _update() local m=mode _u() if mode~=m then printh("ENDED "..mode.." "..(time0-dusk).." "..(lostwhy or "")) end end
function dset() end`;
	writeFileSync(join(dir, 'main.lua'), lua);
	writeFileSync(
		join(dir, 'main.p8'),
		readFileSync(join(here, 'main.p8'), 'utf8'),
	);
}

function script(path) {
	const out = [];
	let f = 0;
	const held = path.flatMap(([b, n]) => Array(n).fill(b & 31));
	for (let bit = 0; bit < 5; bit++)
		for (let i = 0, from = -1; i <= held.length; i++) {
			const down = (held[i] >> bit) & 1;
			if (down && from < 0) from = i;
			if (!down && from >= 0) {
				out.push(`${from}-${i - 1}:${NAMES[bit]}`);
				from = -1;
			}
		}
	return out.join(',');
}

const ns = process.argv.slice(2).map(Number);
for (const n of ns.length ? ns : L.map((_, i) => i + 1)) {
	const l = L[n - 1],
		runs = [];
	if (/(^|\/)[dx],/.test(l[4]))
		for (let s = 1; s <= 24 && runs.length < 6; s++) {
			const r = play(l, n, {}, 0, s);
			if (r.mode === 'won') runs.push([r.log, r.time0 - r.dusk]);
		}
	else
		for (const o of [
			{},
			{cell: 3},
			{hold: 4},
			{hold: 8},
			{weight: 1.1},
			{hold: 5, cell: 3},
		]) {
			const r = solve(l, n, {max: 60000, ...o});
			if (r.ok) runs.push([r.path, r.frames]);
		}
	let won = 0,
		said = '';
	for (const [path] of runs) {
		const dir = mkdtempSync(join(tmpdir(), 'rope-'));
		probe(dir, n);
		const out = JSON.parse(
			execFileSync(
				'node',
				[
					bin,
					'playtest',
					'run',
					join(dir, 'main.p8'),
					'--input',
					script(path),
					'--shot-dir',
					join(dir, 's'),
					'--json',
				],
				{encoding: 'utf8', maxBuffer: 1e8},
			),
		);
		const m = /ENDED (\w+) (\S+)/.exec(out.printh);
		if (m?.[1] === 'won') won++;
		else
			said =
				m?.[0] ??
				(/runtime error[^]*/.exec(out.printh)?.[0] ?? 'no end').slice(0, 200);
	}
	const t = Math.min(...runs.map((r) => r[1])) / 30;
	console.log(
		`${String(n).padStart(2)} ${l[0]}: ${won}/${runs.length} simulated wins also win in PICO-8 ${said}; fastest ${t.toFixed(1)}s`,
	);
}
