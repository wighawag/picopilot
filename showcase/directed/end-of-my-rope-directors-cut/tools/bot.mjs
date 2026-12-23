// A player for the dog fields: plans ~1s ahead by random shooting, commits to 8
// frames (a human reaction), and fumbles a share of its inputs.
// usage: bot.mjs <levels.lua|-> <n> <dogBase> <dogLv> <fumble> <tries>
import {Sim, dist, levels} from './sim.mjs';
import {solve} from './solve.mjs';

function score(s, l0, t0, way) {
	if (s.mode === 'lost') return -5000;
	if (s.mode === 'won') return 9000 + s.dusk;
	const g = s.g,
		p = s.rope.at(-1),
		A = (o) => Math.atan2(o.y - p.y, o.x - p.x);
	const da = (a, b) =>
		Math.abs(((a - b + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) / (2 * Math.PI);
	let v =
			(l0 - s.left) * 600 +
			(s.trips - t0) * 150 +
			s.saws.reduce((n, q) => n + q.n * 4, 0),
		b = 200;
	for (const o of s.items)
		if (o.k === 'c' || o.k === 'q') b = Math.min(b, dist(o.x, o.y, g.x, g.y));
		else if (o.k === 'm')
			b = Math.min(
				b,
				da(A(g), A(o)) * 150 +
					Math.max(0, dist(p.x, p.y, o.x, o.y) - dist(p.x, p.y, g.x, g.y)),
			);
	for (const q of s.posts)
		if (q.k === 's') {
			const r = s.rope.find((r) => r.o === q);
			b = Math.min(
				b,
				40 +
					Math.abs(dist(q.x, q.y, g.x, g.y) - 12) -
					(r ? Math.abs(r.a) : 0) * 80,
			);
		}
	if (!s.free)
		for (const q of s.saws)
			if (q.n < 60) {
				b = Math.abs(dist(q.x, q.y, g.x, g.y) - 14) + da(A(g), A(q)) * 100;
				break;
			}
	if (way) b = dist(way.x, way.y, g.x, g.y);
	if (s.free) b = dist(122, 68, g.x, g.y);
	if (b < 200) v -= b;
	for (const d of s.dogs)
		if (d.st === 'run' || d.st === 'wake') {
			const e = dist(d.x, d.y, g.x, g.y);
			if (e < 24) v -= (24 - e) * 3;
			if (d.hp) v -= da(A(g), A(d)) * 40;
		}
	return v - (s.rope.length - 1) * 3;
}

export function play(level, lv, tune, fumble, seed, NS = 40) {
	let r = seed * 7919 + 13;
	const rnd = (n) =>
		Math.floor(((r = (r * 48271) % 2147483647) / 2147483647) * n);
	const act = () => rnd(3) + rnd(3) * 4 + (rnd(2) ? 16 : 0);
	const s = Sim.load(level, lv, tune);
	s.log = [];
	let best = null,
		way = null,
		stuck = 0,
		left = s.left,
		hold = 0;
	while (s.mode === 'play') {
		// Every dog worn out: what is left is a puzzle, so let the solver walk it.
		if (s.dogs.length && s.dogs.every((d) => d.st === 'tired')) {
			const r = solve(level, lv, {from: s.clone(), max: 40000, bite: false});
			if (r.ok) {
				for (const [b, k] of r.path) {
					s.log.push([b, k]);
					for (let i = 0; i < k; i++) s.step(b);
				}
				if (s.mode !== 'play') break;
			}
		}
		// Wound up the wrong way: wander off for a moment, then look again.
		if (s.left < left || s.trips > hold) {
			left = s.left;
			hold = s.trips;
			stuck = 0;
			way = null;
		}
		if (++stuck > 20) {
			way = way ? null : {x: 10 + rnd(108), y: 18 + rnd(100)};
			stuck = way ? 6 : 0;
		}
		let top = -1e9,
			plan = null;
		for (let n = 0; n < NS; n++) {
			const q = n === 0 && best ? best : [act(), act(), act(), act()];
			if (n % 3 === 0 && n) q[1] = q[2] = q[0];
			const c = s.clone();
			for (const b of q) for (let k = 0; k < 8; k++) c.step(b);
			const v = score(c, s.left, s.trips, way) + rnd(100) / 50;
			if (v > top) {
				top = v;
				plan = q;
			}
		}
		const b = rnd(100) < fumble ? act() : plan[0];
		s.log.push([b, 8]);
		for (let k = 0; k < 8; k++) s.step(b);
		best = [plan[1], plan[2], plan[3], plan[3]];
	}
	return s;
}
if (process.argv[1] === new URL(import.meta.url).pathname) {
	const [file, n, base, per, fumble, tries] = process.argv.slice(2);
	const L = levels(file === '-' ? undefined : file)[n - 1];
	let won = 0,
		t = 0;
	const why = {};
	for (let i = 1; i <= +tries; i++) {
		const s = play(L, +n, {dogBase: +base, dogLv: +per}, +fumble, i);
		if (s.mode === 'won') {
			won++;
			t += (s.time0 - s.dusk) / 30;
		} else why[s.why] = (why[s.why] ?? 0) + 1;
	}
	console.log(
		`${n} ${L[0]} base=${base} per=${per} fumble=${fumble}: won ${won}/${tries} avg ${(t / won || 0).toFixed(0)}s ${JSON.stringify(why)}`,
	);
}
