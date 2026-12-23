// Searches a level for its fastest solution (weighted: near-fastest).
// usage: node solve.mjs [levels.lua|-] <n>... ; exports solve() for design work.
import {Sim, dist, levels} from './sim.mjs';

const DIRS = [1, 2, 4, 8, 5, 9, 6, 10];

class Heap {
	a = [];
	push(k, v) {
		const a = this.a;
		let i = a.push([k, v]) - 1;
		while (i) {
			const p = (i - 1) >> 1;
			if (a[p][0] <= a[i][0]) break;
			[a[p], a[i]] = [a[i], a[p]];
			i = p;
		}
	}
	pop() {
		const a = this.a,
			r = a[0],
			l = a.pop();
		if (a.length) {
			a[0] = l;
			for (let i = 0; ;) {
				let c = 2 * i + 1;
				if (c >= a.length) break;
				if (c + 1 < a.length && a[c + 1][0] < a[c][0]) c++;
				if (a[i][0] <= a[c][0]) break;
				[a[c], a[i]] = [a[i], a[c]];
				i = c;
			}
		}
		return r[1];
	}
	get size() {
		return this.a.length;
	}
}

function key(s, cell) {
	const g = s.g;
	let k = `${Math.round(g.x / cell)},${Math.round(g.y / cell)}|${s.len}|${s.anchor.x},${s.anchor.y}|`;
	for (const p of s.rope)
		k += `${p.o.x},${p.o.y},${p.s},${s.rope.length > 1 ? Math.round(p.a * 6) : 0};`;
	k +=
		'|' +
		s.posts.length +
		s.items.map((o) => (o.k === 'b' ? '' : `${o.x}.${o.y}`)).join();
	for (const d of s.dogs)
		k += `|${d.st}${d.hp ?? ''}${d.st === 'sleep' ? '' : `,${Math.round(d.x / 8)},${Math.round(d.y / 8)},${d.t >> 4}`}`;
	for (const w of s.saws) k += '|' + (w.n >> 3);
	return k + (s.lock === null ? '' : 'L' + Math.round(s.lock / 6));
}

/** Rough frames still needed: how much is left, plus the way to the nearest target. */
function rest(s) {
	let near = 200;
	for (const o of s.items)
		if ('cqm'.includes(o.k))
			near = Math.min(near, dist(o.x, o.y, s.g.x, s.g.y));
	for (const q of s.posts)
		if (q.k === 's') {
			const p = s.rope.find((r) => r.o === q);
			near = Math.min(
				near,
				dist(q.x, q.y, s.g.x, s.g.y) +
					40 -
					(p ? 40 * Math.min(1, Math.abs(p.a)) : 0),
			);
		}
	if (near === 200) near = 0;
	return s.left * 25 + near / 1.5;
}

export function solve(
	level,
	lv,
	{
		max = 300000,
		hold = 6,
		cell = 4,
		weight = 1.5,
		bite = level[4].match(/(^|\/)[mdxz]/) !== null,
		tune,
		avoid,
		from,
	} = {},
) {
	const start = from ?? Sim.load(level, lv, tune),
		seen = new Set(),
		heap = new Heap();
	heap.push(0, {s: start, f: 0, prev: null, b: 0});
	const acts = bite ? [...DIRS, ...DIRS.map((d) => d | 16), 0] : DIRS;
	let n = 0;
	while (heap.size && n < max) {
		const node = heap.pop();
		const k = key(node.s, cell);
		if (seen.has(k)) continue;
		seen.add(k);
		n++;
		for (const b of acts) {
			const s = node.s.clone();
			let f = 0;
			while (f < hold && s.mode === 'play') {
				s.step(b);
				f++;
			}
			if (s.mode === 'lost' || avoid?.(s, node.s)) continue;
			const next = {s, f: node.f + f, prev: node, b, n: f};
			if (s.mode === 'won') {
				const path = [];
				for (let e = next; e.prev; e = e.prev) path.unshift([e.b, e.n]);
				return {ok: true, frames: next.f, states: n, path};
			}
			if (!seen.has(key(s, cell))) heap.push(next.f + weight * rest(s), next);
		}
	}
	return {ok: false, states: n, exhausted: heap.size === 0};
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
	const [file, ...ns] = process.argv.slice(2),
		L = levels(file === '-' ? undefined : file);
	for (const n of ns.length ? ns.map(Number) : L.map((_, i) => i + 1)) {
		const t = Date.now(),
			r = solve(L[n - 1], n);
		console.log(
			n,
			L[n - 1][0],
			r.ok
				? `${(r.frames / 30).toFixed(1)}s`
				: r.exhausted
					? 'NO SOLUTION'
					: 'gave up',
			`${r.states} states`,
			`${Date.now() - t}ms`,
		);
	}
}
