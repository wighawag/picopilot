// Searches random layouts for good puzzles. usage: gen.mjs <recipe> <seconds> <seed>
// A recipe is "a1 q4 p2": how many of each thing. Prints the best as JSON lines.
import {solve} from './solve.mjs';
import {minRope, naive, orders} from './judge.mjs';
const [recipe, secs, seed] = [
	process.argv[2],
	+process.argv[3],
	+process.argv[4],
];
let r = seed * 7919 + 1;
const rnd = (n) =>
	Math.floor(((r = (r * 48271) % 2147483647) / 2147483647) * n);
const end = Date.now() + secs * 1000;
const found = [];
let tried = 0;
while (Date.now() < end) {
	tried++;
	const pts = [],
		out = [];
	let bad = false;
	for (const part of recipe.split(' '))
		for (let i = 0; i < +part.slice(1); i++) {
			let x,
				y,
				n = 0;
			do {
				x = 12 + rnd(27) * 4;
				y = 24 + rnd(24) * 4;
			} while (pts.some(([a, b]) => Math.hypot(a - x, b - y) < 20) && ++n < 60);
			if (n >= 60) bad = true;
			pts.push([x, y]);
			out.push(`${part[0]},${x},${y}`);
		}
	if (bad) continue;
	const L = ['x', '', 130, 90, out.join('/')];
	const m = minRope(L, 3);
	if (!m || m > 118) continue;
	L[2] = m + 4;
	if ([1, 2, 3].some((s) => naive(L, 3, s))) continue;
	const sol = solve(L, 3, {max: 60000});
	if (!sol.ok || sol.frames < 150) continue;
	const kinds = [...'qsj'].filter((k) => recipe.includes(k)).join('');
	const [ok, all] = kinds ? orders(L, 3, kinds) : [1, 1];
	if (!ok) continue;
	found.push({
		score: sol.frames / 30 + 12 * (1 - ok / all),
		secs: +(sol.frames / 30).toFixed(1),
		ok,
		all,
		len: L[2],
		things: L[4],
	});
}
found.sort((a, b) => b.score - a.score);
console.log(`# ${recipe}: tried ${tried}, kept ${found.length}`);
for (const f of found.slice(0, 4)) console.log(JSON.stringify(f));
