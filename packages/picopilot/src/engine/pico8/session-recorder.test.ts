import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {
	buildDriveScript,
	heldToPresses,
	parseInputScript,
	pressesToHeld,
} from './drive.js';
import {parseReplay} from './replay.js';
import {SessionRecorder} from './session-recorder.js';

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'pp-recorder-'));
});
afterEach(() => rmSync(dir, {recursive: true, force: true}));

const recorder = () =>
	new SessionRecorder({
		dir,
		tool: '1.0.0',
		cart: {path: '../main.p8', sha256: 'a'.repeat(64)},
		seed: 3,
	});
const saved = () => parseReplay(readFileSync(join(dir, 'replay.json'), 'utf8'));

describe('heldToPresses', () => {
	it('is the inverse of pressesToHeld', () => {
		for (const held of [[], [0, 0], [1, 1, 0, 1], [0, 48, 16, 16, 63, 0]]) {
			expect(pressesToHeld(heldToPresses(held), held.length)).toEqual(held);
		}
	});
});

describe('SessionRecorder', () => {
	it('replays to the frames, inputs and shots of the session', () => {
		const png = join(dir, 'live.png');
		writeFileSync(png, 'png');
		const r = recorder();
		r.shot('play0', png); // before the first frame
		r.step(2);
		r.input(0b10010); // right + o
		r.step(1);
		r.input(0b10); // right stays held
		r.step(3);
		r.shot('play1', png);
		r.shot('play2', png); // the same frame again
		const replay = saved();
		expect(replay).toMatchObject({
			input: '2-5:right, 2:o',
			frames: 6,
			shotFrames: [-1, 5, 5],
			seed: 3,
			result: {
				exitReason: 'sentinel',
				shots: [
					{frame: -1, file: 'shots/play0.png'},
					{frame: 5, file: 'shots/play1.png'},
					{frame: 5, file: 'shots/play2.png'},
				],
			},
		});
		const script = buildDriveScript({
			presses: parseInputScript(replay.input),
			frames: replay.frames,
			shotFrames: replay.shotFrames,
		});
		expect(script.map((c) => ('held' in c ? c.held : c.op))).toEqual([
			'shot',
			0,
			'step',
			'step',
			0b10010,
			'step',
			0b10,
			'step',
			'step',
			'step',
			'shot',
			'shot',
			'quit',
		]);
	});

	it('is on disk after every step, and keeps the frames a crash happened in', () => {
		const r = recorder();
		expect(r.started).toBe(false);
		r.step(5);
		expect(saved().frames).toBe(5);
		r.step(10);
		r.failed('exit');
		expect(saved()).toMatchObject({frames: 15, result: {exitReason: 'exit'}});
	});
});
