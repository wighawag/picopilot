import {describe, expect, it} from 'vitest';

import {mergeSfxRow, setMusicSection} from '../audio/section.js';
import {Cart} from './cart.js';
import {findEmptyReferences} from './empty-refs.js';
import {GfxSheet} from './gfx.js';

/** Sprite 1 drawn, sfx 2 audible, music 0 plays sfx 2, music 1 is all off. */
function cart(): Cart {
	const c = Cart.parse(
		'pico-8 cartridge // http://www.pico-8.com\nversion 42\n__lua__\n\n',
	);
	const sheet = GfxSheet.fromBody(undefined);
	sheet.setPixel(9, 1, 8);
	sheet.commit(c);
	mergeSfxRow(c, 2, ROW);
	setMusicSection(c, '00 02424344\n00 41424344\n');
	return c;
}
const ROW = `00100000${'18055'.padEnd(160, '0')}`;

const refs = (lua: string, c = cart()) =>
	findEmptyReferences(c, lua).map((r) => `${r.kind} ${r.index}`);

describe('findEmptyReferences', () => {
	it('names each empty sprite, silent sfx and silent pattern once', () => {
		expect(
			refs(
				'spr(1,x,y) spr(3,x,y) spr(3,0,0) sfx(2) sfx(3,3) music(0) music(1,0,7)',
			),
		).toEqual(['sprite 3', 'sfx 3', 'music 1']);
	});

	it('counts an sfx whose notes all have volume 0 as silent', () => {
		const c = cart();
		mergeSfxRow(c, 5, `00100000${'18000'.repeat(32)}`);
		expect(refs('sfx(5)', c)).toEqual(['sfx 5']);
	});

	it('looks at the whole block a multi-tile spr draws', () => {
		expect(refs('spr(0,x,y,2,1)')).toEqual([]);
		expect(refs('spr(0,x,y)')).toEqual(['sprite 0']);
		expect(refs('spr(0,x,y,w,h)')).toEqual([]);
	});

	it('ignores stop calls, computed ids, comments, strings and definitions', () => {
		expect(
			refs(
				'sfx(-1) music(-1) spr(f+1,x,y) spr(3+t%2,x,y)\n-- sfx(9)\n// sfx(9)\n?"sfx(9)"\n--[[ spr(9) ]]\nfunction sfx(n) end g.spr(9) myspr(9)',
			),
		).toEqual([]);
	});

	it('keeps quiet when the cart fills that memory itself', () => {
		expect(refs('sset(0,0,8) spr(3,0,0) sfx(3)')).toEqual(['sfx 3']);
		expect(refs('memcpy(0,0x8000,64) spr(3,0,0) sfx(3)')).toEqual([]);
		expect(refs('px9_decomp(0,0,0x2000,sget,sset) spr(3,0,0)')).toEqual([]);
		expect(refs('p.reload-=1 sfx(3)')).toEqual(['sfx 3']);
		expect(refs('local p=poke p(0,1) spr(3,0,0) sfx(3)')).toEqual([]);
	});
});
