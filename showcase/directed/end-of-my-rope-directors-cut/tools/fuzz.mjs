// Random walks on every field, looking for a position no direction gets out of.
import {Sim, dist, levels} from './sim.mjs';
const L = levels(),
	all = [1, 2, 4, 8, 5, 6, 9, 10];
let seed = 5;
const rnd = (n) =>
	Math.floor(((seed = (seed * 48271) % 2147483647) / 2147483647) * n);
let frozen = 0,
	checked = 0;
L.forEach((l, i) => {
	for (let run = 0; run < 60; run++) {
		const s = Sim.load(l, i + 1);
		for (const d of s.dogs) d.st = 'tired'; // out of the way
		for (let k = 0; k < 250 && s.mode === 'play'; k++) {
			if (s.dogs[0]?.st === 'wake') s.dogs[0].st = 'tired';
			const b = all[rnd(8)] | (rnd(5) ? 0 : 16);
			for (let f = rnd(20) + 2; f > 0; f--) s.step(b);
			if (s.mode !== 'play') break;
			checked++;
			// One frame may be blocked by a post: allow a few to slide free.
			if (
				!all.some((d) => {
					const c = s.clone();
					for (let f = 0; f < 6; f++) c.step(d);
					return c.mode !== 'play' || dist(c.g.x, c.g.y, s.g.x, s.g.y) > 1;
				})
			) {
				frozen++;
				if (frozen < 6)
					console.log(
						'frozen',
						i + 1,
						l[0],
						s.g,
						s.len,
						s.used(),
						s.rope.length,
					);
			}
		}
	}
});
console.log(`${checked} positions, ${frozen} frozen`);
