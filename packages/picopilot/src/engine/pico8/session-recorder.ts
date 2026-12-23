/**
 * Records a LIVE playtest session as a replay artifact (ADR-0021): the same
 * `replay.json` a one-shot `--record` writes, so `playtest replay` plays either.
 *
 * It is written after EVERY verb, not at the end: a session can die with PICO-8,
 * be reaped when idle, or lose its daemon, and those are runs worth keeping.
 */

import {copyFileSync, mkdirSync, renameSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {heldToPresses} from './drive.js';
import {
	formatInputScript,
	type Replay,
	REPLAY_FILE,
	type ReplayShot,
	serializeReplay,
} from './replay.js';

/** What a session recording needs from `playtest start`. */
export interface SessionRecording {
	/** The dir to record into. It already holds the played cart. */
	readonly dir: string;
	readonly tool: Replay['tool'];
	readonly cart: Replay['cart'];
	readonly seed: Replay['seed'];
}

/** Accumulates a live session's verbs and keeps its `replay.json` current. */
export class SessionRecorder {
	/** The artifact's path. It exists once a frame has been played. */
	readonly path: string;
	/** The held-buttons byte of each frame played so far. */
	private readonly frames: number[] = [];
	private readonly shotFrames: number[] = [];
	private readonly shots: ReplayShot[] = [];
	private held = 0;
	private exitReason: Replay['result']['exitReason'] = 'sentinel';

	constructor(private readonly recording: SessionRecording) {
		this.path = join(recording.dir, REPLAY_FILE);
	}

	/** Whether there is anything to replay yet. */
	get started(): boolean {
		return this.frames.length > 0;
	}

	input(held: number): void {
		this.held = held;
	}

	/**
	 * Notes frames about to be played. Called BEFORE they run, so a step that
	 * crashes or hangs the cart is part of the recording.
	 */
	step(frames: number): void {
		for (let i = 0; i < frames; i++) this.frames.push(this.held);
		this.write();
	}

	/** Notes a shot of the current frame, and keeps a copy of its PNG. */
	shot(name: string, screenshot: string | undefined): void {
		const frame = this.frames.length - 1;
		this.shotFrames.push(frame);
		if (screenshot !== undefined) {
			const file = `shots/${name}.png`;
			mkdirSync(join(this.recording.dir, 'shots'), {recursive: true});
			copyFileSync(screenshot, join(this.recording.dir, file));
			this.shots.push({frame, file});
		}
		this.write();
	}

	/** Notes that the cart hung or PICO-8 quit. */
	failed(exitReason: 'timeout' | 'exit'): void {
		this.exitReason = exitReason;
		this.write();
	}

	private write(): void {
		if (!this.started) return;
		const {tool, cart, seed} = this.recording;
		// Rename over, so a killed daemon never leaves half a file.
		const tmp = `${this.path}.tmp`;
		writeFileSync(
			tmp,
			serializeReplay({
				tool,
				cart,
				input: formatInputScript(heldToPresses(this.frames)),
				frames: this.frames.length,
				shotFrames: this.shotFrames,
				seed,
				result: {exitReason: this.exitReason, shots: this.shots},
			}),
		);
		renameSync(tmp, this.path);
	}
}
