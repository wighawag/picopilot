// A port of the game rules in ../main.lua (no drawing, no sound), fast enough to
// search. It is a DESIGN tool: solutions are checked in the real cart.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const TAU = Math.PI * 2;
const mid = (a, b, c) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
const sgn = (a) => (a < 0 ? -1 : 1);
const cos = (a) => Math.cos(a * TAU);
const sin = (a) => -Math.sin(a * TAU);
const atan2 = (dx, dy) => {
	const a = Math.atan2(-dy, dx) / TAU;
	return a < 0 ? a + 1 : a;
};
const ang = (p, x, y) => atan2(x - p.x, y - p.y);
const norm = (a) => {
	const v = (a + 0.5) % 1;
	return (v < 0 ? v + 1 : v) - 0.5;
};
export const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const segd = (x, y, a, b) => {
	const dx = b.x - a.x,
		dy = b.y - a.y,
		l = dx * dx + dy * dy;
	const t = l < 0.001 ? 0 : mid(0, ((x - a.x) * dx + (y - a.y) * dy) / l, 1);
	return dist(x, y, a.x + dx * t, a.y + dy * t);
};

export function levels(
	file = fileURLToPath(new URL('../main.lua', import.meta.url)),
) {
	const src = readFileSync(file, 'utf8');
	return src
		.match(/lvls=split\(\[\[([\s\S]*?)\]\]/)[1]
		.split('\n')
		.map((l) => l.split('|'));
}

export class Sim {
	static load(level, lv, tune = {}) {
		const s = new Sim();
		s.lv = lv;
		s.tune = {dogBase: 0.95, dogLv: 0.015, ...tune};
		s.len = +level[2];
		s.time0 = s.dusk = level[3] * 30;
		s.posts = [];
		s.items = [];
		s.dogs = [];
		s.water = [];
		s.saws = [];
		s.gate = null;
		s.free = false;
		s.cut = 0;
		s.left = 0;
		s.lock = null;
		s.tight = s.bite = s.reel = false;
		s.mode = 'play';
		s.trips = 0;
		s.why = '';
		s.g = {x: 64, y: 64};
		for (const t of level[4].split('/')) {
			const [k, x, y, r, h] = t.split(',').map((v, i) => (i ? +v : v));
			const o = {k, x, y, r, h, t: 0};
			if ('ahpsj'.includes(k)) {
				s.posts.push(o);
				if (k === 'a') {
					s.g.x = x + 9;
					s.g.y = y + 2;
					s.tie(o);
					o.k = 'h';
				}
				if (k === 's') s.left++;
			} else if ('cmq'.includes(k)) {
				s.items.push(o);
				s.left++;
			} else if ('bf'.includes(k)) s.items.push(o);
			else if (k === 'w') s.water.push(o);
			else if (k === 'x') {
				o.n = 0;
				s.saws.push(o);
				s.left++;
			} else if (k === 'g') {
				s.gate = o;
				s.left++;
			} else {
				Object.assign(o, {
					vx: 0,
					vy: 0,
					hx: x,
					hy: y,
					st: k === 'z' ? 'sleep' : 'wake',
					t: 80,
				});
				if (k === 'd' && o.r) {
					o.hp = o.r;
					s.left++;
				}
				if (k !== 'k') o.r = undefined;
				s.dogs.push(o);
			}
		}
		return s;
	}
	clone() {
		const s = Object.assign(new Sim(), this);
		const map = new Map();
		const cp = (o) => {
			const n = {...o};
			map.set(o, n);
			return n;
		};
		s.posts = this.posts.map(cp);
		s.g = {...this.g};
		s.items = this.items.map((o) => ({...o}));
		s.dogs = this.dogs.map((o) => ({...o}));
		s.saws = this.saws.map((o) => ({...o}));
		s.anchor = map.get(this.anchor) ?? {...this.anchor};
		s.rope = this.rope.map((p) => ({...p, o: map.get(p.o) ?? s.anchor}));
		return s;
	}
	coil(p, a) {
		return p === this.rope[0] && this.rope.length === 1
			? 0
			: Math.max(0, a * p.s) * 16;
	}
	turn(p, x, y) {
		const n = ang(p, x, y);
		p.a += norm(n - p.d);
		p.d = n;
	}
	tie(o) {
		this.rope = [
			{x: o.x, y: o.y, o, s: 1, a: 0, d: ang(o, this.g.x, this.g.y), l: 0},
		];
		this.anchor = o;
	}
	used() {
		const p = this.rope.at(-1);
		return p.l + this.coil(p, p.a) + dist(p.x, p.y, this.g.x, this.g.y);
	}
	sweep(ax, ay, bx, by) {
		const R = this.rope;
		for (let n = 0; n < 8; n++) {
			const p = R.at(-1),
				a0 = ang(p, ax, ay),
				da = norm(ang(p, bx, by) - a0);
			const s = sgn(da),
				d0 = dist(p.x, p.y, ax, ay),
				d1 = dist(p.x, p.y, bx, by);
			let ba = Math.abs(da),
				bq = null;
			for (const q of this.posts) {
				if (q === p.o) continue;
				const qa = norm(ang(p, q.x, q.y) - a0) * s;
				if (
					qa > 0 &&
					qa <= ba &&
					dist(p.x, p.y, q.x, q.y) < d0 + ((d1 - d0) * qa) / Math.abs(da)
				) {
					ba = qa;
					bq = q;
				}
			}
			if (!bq) break;
			this.turn(p, bq.x, bq.y);
			const q = {
				x: bq.x,
				y: bq.y,
				o: bq,
				s,
				a: 0,
				d: p.d,
				l: p.l + this.coil(p, p.a) + dist(p.x, p.y, bq.x, bq.y),
			};
			R.push(q);
			const r = dist(bq.x, bq.y, ax, ay);
			ax = q.x + cos(q.d) * r;
			ay = q.y + sin(q.d) * r;
		}
		let p = R.at(-1);
		this.turn(p, bx, by);
		while (R.length > 1 && p.a * p.s < -0.002) {
			R.pop();
			p = R.at(-1);
			this.turn(p, bx, by);
		}
	}
	unpost(q) {
		this.posts = this.posts.filter((o) => o !== q);
		const old = this.rope,
			nr = [old[0]],
			g = this.g;
		this.rope = nr;
		nr[0].d = ang(nr[0], old[1]?.x ?? g.x, old[1]?.y ?? g.y);
		for (let i = 1; i < old.length; i++) if (old[i].o !== q) nr.push(old[i]);
		for (let i = 1; i < nr.length; i++) {
			const p = nr[i - 1],
				c = nr[i];
			c.l = p.l + this.coil(p, p.a) + dist(p.x, p.y, c.x, c.y);
		}
		const p = nr.at(-1);
		if (p.o === old.at(-1).o) return;
		p.d = ang(p, q.x, q.y);
		this.sweep(q.x, q.y, g.x, g.y);
	}
	ropehit(x, y, r) {
		if (!this.tight) return false;
		for (let i = 0; i < this.rope.length; i++)
			if (segd(x, y, this.rope[i], this.rope[i + 1] ?? this.g) < r) return true;
		return false;
	}
	inwater(x, y, r) {
		return this.water.some(
			(w) =>
				x > w.x - r && x < w.x + w.r + r && y > w.y - r && y < w.y + w.h + r,
		);
	}
	lose(why) {
		this.mode = 'lost';
		this.why = why;
	}
	move(b) {
		const g = this.g;
		let dx = (b & 1 ? -1 : 0) + (b & 2 ? 1 : 0),
			dy = (b & 4 ? -1 : 0) + (b & 8 ? 1 : 0);
		const mv = dx !== 0 || dy !== 0;
		if (dx && dy) {
			dx *= 0.707;
			dy *= 0.707;
		}
		const ox = g.x,
			oy = g.y;
		let x = mid(5, ox + dx * 1.5, 122),
			y = mid(15, oy + dy * 1.5, 122);
		if (this.inwater(x, oy, 3)) x = ox;
		if (this.inwater(x, y, 3)) y = oy;
		const u = this.free ? 0 : this.used();
		// A rope a pumpkin just shortened reels the goat in, every other frame so he
		// can still step free.
		if (u <= this.len + 0.5) this.reel = false;
		const cap = this.free
			? 0
			: Math.max(
					this.lock ?? this.len,
					this.reel && this.dusk % 2 < 1 ? u - 1.5 : u,
				);
		let hitch = null;
		for (let i = 0; i < 3; i++) {
			for (const q of this.posts) {
				let d = dist(x, y, q.x, q.y);
				if (d < 6) {
					if (d < 0.1) {
						d = 1;
						x = q.x + 1;
					}
					x = q.x + ((x - q.x) / d) * 6;
					y = q.y + ((y - q.y) / d) * 6;
					if (
						(q.k === 'h' || q.k === 'j') &&
						q !== this.anchor &&
						!this.free &&
						mv
					)
						hitch = q;
				}
			}
			if (!this.free) {
				const p = this.rope.at(-1);
				const lim = cap - p.l - this.coil(p, p.a + norm(ang(p, x, y) - p.d)),
					d = dist(x, y, p.x, p.y);
				if (d - lim > 0 && d > 1) {
					const m = Math.max(lim, 4);
					x = p.x + ((x - p.x) / d) * m;
					y = p.y + ((y - p.y) / d) * m;
				}
			}
		}
		if (!this.free) {
			const p = this.rope.at(-1);
			const bad = (x, y) => {
				const d = dist(x, y, p.x, p.y);
				return (
					Math.max(
						0,
						d - cap + p.l + this.coil(p, p.a + norm(ang(p, x, y) - p.d)) - 1,
					) + Math.max(0, 5.5 - d)
				);
			};
			const v = bad(x, y);
			if (v > 0 && v >= bad(ox, oy)) {
				x = ox;
				y = oy;
			}
		}
		if (this.inwater(x, y, 2.5)) {
			x = ox;
			y = oy;
		}
		if (x < 4 || x > 123 || y < 14 || y > 123) {
			x = ox;
			y = oy;
		}
		g.x = x;
		g.y = y;
		if (!this.free) this.sweep(ox, oy, x, y);
		return hitch;
	}
	step(b) {
		if (this.mode !== 'play') return;
		if (--this.dusk <= 0) return this.lose('dusk');
		this.bite = (b & 48) !== 0 && !this.free;
		if (this.bite) {
			if (this.lock === null)
				this.lock = Math.max(10, Math.min(this.len, this.used() + 0.1));
		} else this.lock = null;
		const hitch = this.move(b),
			g = this.g;
		if (hitch) {
			// a rotten stake (j) is pulled out when you leave it
			const from = this.anchor;
			this.tie(hitch);
			this.lock = null;
			if (from.k === 'j') this.posts = this.posts.filter((o) => o !== from);
		}
		this.tight = !this.free && (this.bite || this.used() > this.len * 0.88);
		if (!this.free)
			for (const p of this.rope)
				if (p.o.k === 's' && p.a * p.s >= 1) {
					this.left--;
					this.unpost(p.o);
					break;
				}
		for (const o of [...this.items]) {
			o.t = Math.max(0, o.t - 1);
			const d = dist(o.x, o.y, g.x, g.y);
			if (o.k === 'c' || o.k === 'q') {
				if (d < 8) {
					this.items = this.items.filter((i) => i !== o);
					this.left--;
					if (o.k === 'q') {
						this.len -= 10;
						this.reel = true;
						if (this.lock !== null) this.lock = Math.min(this.lock, this.len);
					}
				}
			} else if (o.k === 'm') {
				if (this.ropehit(o.x, o.y, 3)) {
					this.items = this.items.filter((i) => i !== o);
					this.left--;
				}
			} else if (o.k === 'f') {
				if (this.ropehit(o.x, o.y, 3)) return this.lose('roses');
			} else if (o.t === 0 && (d < 7 || this.ropehit(o.x, o.y, 3))) {
				o.t = 45;
				for (const z of this.dogs)
					if (z.st === 'sleep') {
						z.st = 'wake';
						z.t = 30;
					}
			}
		}
		for (const d of this.dogs) this.updog(d);
		if (this.mode !== 'play') return;
		for (const s of this.saws)
			if (!this.free && s.n < 60 && this.ropehit(s.x, s.y, 7) && ++s.n >= 60) {
				this.cut++;
				this.left--;
				if (this.cut < this.saws.length) {
					this.dogs[0].st = 'wake';
					this.dogs[0].t = 30;
				} else {
					this.free = true;
					this.tight = false;
					this.lock = null;
					for (const z of this.dogs)
						if (z.st === 'sleep') {
							z.st = 'wake';
							z.t = 36;
						}
				}
			}
		if (this.gate && this.free && g.x > 115 && Math.abs(g.y - this.gate.y) < 13)
			this.left = 0;
		if (this.left <= 0) this.mode = 'won';
	}
	updog(d) {
		const g = this.g;
		d.t--;
		const gd = dist(d.x, d.y, g.x, g.y);
		if (d.st === 'tired') return;
		if (d.st === 'sleep') {
			if (gd < 8) {
				d.st = 'wake';
				d.t = 30;
			}
			return;
		}
		if (d.st === 'stun') {
			d.x += d.vx;
			d.y += d.vy;
			d.vx *= 0.85;
			d.vy *= 0.85;
			if (d.t < 0) {
				if (d.hp === 0) d.st = 'tired';
				else {
					d.st = 'wake';
					d.t = 24;
				}
			}
		} else if (d.st === 'wake') {
			if (d.t < 0) d.st = 'run';
		} else {
			let tx = g.x,
				ty = g.y;
			if (d.r && dist(d.hx, d.hy, tx, ty) > d.r + 10) {
				tx = d.hx;
				ty = d.hy;
			}
			const td = Math.max(1, dist(d.x, d.y, tx, ty));
			const sp = Math.min(
				d.r ? 0.95 : this.tune.dogBase + this.lv * this.tune.dogLv,
				td / 6,
			);
			d.vx += (((tx - d.x) / td) * sp - d.vx) * 0.12;
			d.vy += (((ty - d.y) / td) * sp - d.vy) * 0.12;
			for (const e of this.dogs)
				if (e !== d) {
					const ed = dist(d.x, d.y, e.x, e.y);
					if (ed < 12 && ed > 0.1) {
						d.vx += ((d.x - e.x) / ed) * 0.15;
						d.vy += ((d.y - e.y) / ed) * 0.15;
					}
				}
			if (gd > 6.5 && this.ropehit(d.x, d.y + 1, 3.5)) {
				d.st = 'stun';
				d.t = 100;
				this.trips++;
				d.vx *= 1.8;
				d.vy *= 1.8;
				if (d.hp) {
					d.hp--;
					if (d.hp === 0) this.left--;
				}
				return;
			}
			if (gd < 6.5) this.lose('dog');
		}
		let x = d.x,
			y = d.y;
		if (d.st === 'run') {
			x += d.vx;
			y += d.vy;
		}
		for (const q of this.posts) {
			const e = dist(x, y, q.x, q.y);
			if (e < 5 && e > 0.1) {
				x = q.x + ((x - q.x) / e) * 5;
				y = q.y + ((y - q.y) / e) * 5;
			}
		}
		if (this.inwater(x, d.y, 3)) x = d.x;
		if (this.inwater(x, y, 3)) y = d.y;
		if (d.r) {
			const e = dist(x, y, d.hx, d.hy);
			if (e > d.r) {
				x = d.hx + ((x - d.hx) / e) * d.r;
				y = d.hy + ((y - d.hy) / e) * d.r;
			}
		}
		d.x = mid(5, x, 122);
		d.y = mid(15, y, 122);
	}
}
