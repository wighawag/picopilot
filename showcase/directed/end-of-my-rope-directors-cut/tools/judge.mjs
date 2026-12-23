// How hard is a puzzle to work out? Two measures on top of "is it solvable":
//  - naive(): does a player who always heads for the nearest thing win?
//  - orders(): how many orders of eating/toppling/tying can win at all?
import {Sim, dist} from './sim.mjs';
import {solve} from './solve.mjs';

const toward = (g, t) =>
	(t.x < g.x - 1 ? 1 : t.x > g.x + 1 ? 2 : 0) |
	(t.y < g.y - 1 ? 4 : t.y > g.y + 1 ? 8 : 0);

/** The nearest-first player. Slides round obstacles, gives up on a target after 2s without progress. */
export function naive(level, lv, seed = 1) {
	const s = Sim.load(level, lv);
	let r = seed;
	const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
	const given = new Map();
	let cur = null,
		best = 999,
		stall = 0,
		side = 0,
		slide = 0;
	while (s.mode === 'play') {
		const ts = [
			...s.items.filter((o) => 'cqm'.includes(o.k)),
			...s.posts.filter(
				(o) =>
					o.k === 's' ||
					((o.k === 'h' || o.k === 'j') &&
						o !== s.anchor &&
						(given.get('any') ?? 0) > 0),
			),
		];
		if (!ts.includes(cur)) cur = null;
		if (!cur) {
			ts.sort(
				(a, b) =>
					dist(a.x, a.y, s.g.x, s.g.y) +
					60 * (given.get(a.x + a.k + a.y) ?? 0) -
					dist(b.x, b.y, s.g.x, s.g.y) -
					60 * (given.get(b.x + b.k + b.y) ?? 0),
			);
			cur = ts[0];
			best = 999;
			stall = 0;
			if (!cur) break;
		}
		const d = dist(cur.x, cur.y, s.g.x, s.g.y);
		if (d < best - 0.5) {
			best = d;
			stall = 0;
		} else stall++;
		let b;
		if (cur.k === 's' && d < 16) {
			const a = Math.atan2(s.g.y - cur.y, s.g.x - cur.x) + 0.5;
			b = toward(s.g, {
				x: cur.x + Math.cos(a) * 11,
				y: cur.y + Math.sin(a) * 11,
			});
		} else if (slide > 0) {
			slide--;
			b = side;
		} else {
			b = toward(s.g, cur);
			if (stall > 6 && stall % 12 === 7) {
				side = [1, 2, 4, 8, 5, 6, 9, 10][Math.floor(rnd() * 8)];
				slide = 10;
			}
		}
		if (cur.k === 'm' && d < 24) b |= 16;
		s.step(b);
		if (stall > (cur.k === 's' ? 150 : 60)) {
			const k = cur.x + cur.k + cur.y;
			given.set(k, (given.get(k) ?? 0) + 1);
			given.set('any', 1);
			cur = null;
		}
	}
	return s.mode === 'won' ? (s.time0 - s.dusk) / 30 : 0;
}

const perms = (a) =>
	a.length < 2
		? [a]
		: a.flatMap((x, i) =>
				perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p]),
			);

/** [orders that win, all orders] over the things matching `kinds`. */
export function orders(level, lv, kinds = 'qs', max = 15000) {
	const s0 = Sim.load(level, lv);
	const ids = [...s0.items, ...s0.posts]
		.filter((o) => kinds.includes(o.k))
		.map((o) => `${o.x},${o.y}`);
	const list = (s) =>
		new Set(
			[...s.items, ...s.posts]
				.filter((o) => kinds.includes(o.k))
				.map((o) => `${o.x},${o.y}`),
		);
	const all = perms(ids);
	let ok = 0;
	for (const p of all) {
		const avoid = (s) => {
			const l = list(s),
				gone = p.length - l.size;
			return p.slice(0, gone).some((id) => l.has(id));
		};
		if (solve(level, lv, {avoid, max}).ok) ok++;
	}
	return [ok, all.length];
}

/** The shortest rope the level can be won with, or 0. */
export function minRope(level, lv, lo = 24, hi = 130, max = 25000) {
	const at = (len) =>
		solve([level[0], level[1], len, level[3], level[4]], lv, {max});
	if (!at(hi).ok) return 0;
	while (hi - lo > 1) {
		const m = (lo + hi) >> 1;
		if (at(m).ok) hi = m;
		else lo = m;
	}
	return hi;
}
