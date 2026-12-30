/**
 * The command line of an async app, run as programs as it is used: a whole
 * session among agents at once, and its room looked at after. The app is
 * Lanes, with no more than its manifest and its `schema/`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Effect } from 'effect';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { startAsyncArtifact } from '../../artifacts/async_artifacts.ts';
import { DRAWS, FAILS, failingAtPlace, STEPS, writeLanes } from '../../test/async_apps.ts';
import { rootSeedsFrom } from '../../test/root_seeds.ts';
import { APP_ID, writePickUp, type WrittenApp } from '../../test/test_app.ts';
import type { SessionCommand } from '../session_cli.ts';

// A test runs several programs one after another, each of which loads the devkit anew.
vi.setConfig({ testTimeout: 20_000 });

const lanesWritten = writeLanes({ name: 'async-cli' });
const failing = writeLanes({ name: 'async-cli-failing', app: failingAtPlace(3) });
const pickUp = writePickUp('async-cli-sync');
afterAll(() => {
	for (const written of [lanesWritten, failing, pickUp]) {
		written.remove();
	}
});

/** Runs the program of `command`, on the rooms of `written`, in its folder. */
const run = ({ command, typed, written = lanesWritten }: { readonly command: SessionCommand; readonly typed: ReadonlyArray<string | number>; readonly written?: WrittenApp }) => {
	const program = fileURLToPath(new URL(`../session_${command}.ts`, import.meta.url));
	const { status, stdout, stderr } = spawnSync(process.execPath, [program, ...typed.map(String), '--artifacts', written.artifactDirectory], { encoding: 'utf8', env: { ...process.env, INIT_CWD: written.folder, NODE_NO_WARNINGS: '1' } });
	return { exitCode: status, out: stdout, err: stderr };
};

/** Runs `tomaton:start` on the app of `written`, and gives what it printed with the room it opened. */
const start = ({ typed, written = lanesWritten }: { readonly typed: ReadonlyArray<string | number>; readonly written?: WrittenApp }) => {
	const ran = run({ command: 'start', typed: ['app', ...typed], written });
	const [, roomId = '', directory = ''] = /, room (\S+), kept in (\S+)$/u.exec(ran.out.split('\n')[0] ?? '') ?? [];
	return { ...ran, roomId, directory };
};

const seedsTyped = (actorCount: number): ReadonlyArray<string> => ['--seed', rootSeedsFrom({ seed: 7, actorCount }).join(',')];

/** The lines of a room's record, as `tomaton:record` prints them. */
const recordOf = ({ roomId, written = lanesWritten }: { readonly roomId: string; readonly written?: WrittenApp }): ReadonlyArray<Record<string, unknown>> =>
	run({ command: 'record', typed: [roomId], written })
		.out.trimEnd()
		.split('\n')
		.map((line) => JSON.parse(line));

describe('tomaton:start', () => {
	it('runs a whole session among agents at once, kept as a room, says its result, and exits with 0', () => {
		const { exitCode, out, err, directory } = start({ typed: [STEPS, DRAWS, '--session-seconds', 12, ...seedsTyped(2)] });
		expect([exitCode, err]).toEqual([0, '']);
		expect(out.split('\n')[0]).toMatch(/^app: Agent 1, Agent 2, root seeds given, room /u);
		expect(out.trimEnd().split('\n').slice(1)).toEqual([expect.stringMatching(/^session over after 400 ticks: result \d+ \d+$/u)]);
		expect(JSON.parse(readFileSync(join(directory, 'artifact.json'), 'utf8'))).toMatchObject({ type: 'async', sessionSeconds: 12, countdownSeconds: 0, frozenAgents: [] });
	});

	it("gives the same result from the same root seeds, and lasts the manifest's longest when no length is typed", () => {
		const [first, again] = [start({ typed: [DRAWS, DRAWS, ...seedsTyped(2)] }), start({ typed: [DRAWS, DRAWS, ...seedsTyped(2)] })];
		const [firstEnding, endingAgain] = [first, again].map(({ out }) => out.split('\n')[1]);
		expect(firstEnding).toBe(endingAgain);
		expect(firstEnding).toMatch(/^session over after 667 ticks: /u);
	});

	it('refuses a person, saying where one takes part, exits with 1, and writes nothing', () => {
		const written = writeLanes({ name: 'async-cli-person' });
		const { exitCode, out, err } = start({ typed: ['person', STEPS], written });
		const isKept = existsSync(written.artifactDirectory);
		written.remove();
		expect([exitCode, out, isKept]).toEqual([1, '', false]);
		expect(err).toMatch(/^refused: a person takes part in a session of an async app on the devkit's pages/u);
	});

	it('refuses a length the app does not take, and any for a sync app, and does not understand one that is no number', () => {
		expect(start({ typed: [STEPS, '--session-seconds', 9] })).toMatchObject({ exitCode: 1, err: 'refused: a session of this app lasts a whole number from 10 to 20 seconds, not 9\n' });
		expect(start({ typed: [0, 0, '--session-seconds', 10], written: pickUp })).toMatchObject({ exitCode: 1, err: 'refused: this app is a sync one, whose session goes scene by scene: it is given no length and no countdown\n' });
		expect(start({ typed: [STEPS, '--session-seconds', 'long'] })).toMatchObject({ exitCode: 2, err: expect.stringMatching(/^--session-seconds needs a whole number of at least 1\n/u) });
	});

	it('says which agent was frozen and why, keeps it, and goes on to the result', () => {
		const { exitCode, out, directory } = start({ typed: [FAILS, STEPS] });
		expect([exitCode, out.trimEnd().split('\n').slice(1)]).toEqual([0, [expect.stringMatching(/^the agent of actor 0 failed at states\.start\.assigns\[1\]\.value: .+: it was frozen$/u), expect.stringMatching(/^session over after /u)]]);
		expect(JSON.parse(readFileSync(join(directory, 'artifact.json'), 'utf8')).frozenAgents).toEqual([{ actorIndex: 0, path: 'states.start.assigns[1].value', message: expect.any(String) }]);
	});

	it('says that the session failed, then why, and exits with 1, the room kept', () => {
		const { exitCode, out, err, roomId } = start({ typed: [STEPS], written: failing });
		expect([exitCode, out.trimEnd().split('\n').at(-1)]).toEqual([1, 'session failed after 19 ticks: over, with no result']);
		expect(err).toMatch(/^the tomaton failed at main\.states\.start\.assigns\[1\]\.value: /u);
		expect(recordOf({ roomId, written: failing }).slice(-2)).toEqual([{ type: 'failed', elapsedMilliseconds: 570, failure: expect.objectContaining({ type: 'tomaton' }) }, expect.objectContaining({ type: 'secret' })]);
	});
});

describe('tomaton:continue', () => {
	it('refuses an async room, and exits with 1', () => {
		const { roomId } = start({ typed: [STEPS] });
		const { exitCode, out, err } = run({ command: 'continue', typed: [roomId, 0, '{"step":1}'] });
		expect([exitCode, out]).toEqual([1, '']);
		expect(err).toMatch(/^refused: an async session takes no action from the command line/u);
	});
});

describe('tomaton:view', () => {
	it("prints the session's time, its length, the view and the result, for an actor, the audience and the revealed view", () => {
		const { roomId, out } = start({ typed: [STEPS, STEPS] });
		const result = (/result (.+)$/mu.exec(out)?.[1] ?? '').split(' ').map(Number);
		const shown = ['0', 'audience', 'revealed'].map((viewer) => JSON.parse(run({ command: 'view', typed: [roomId, viewer] }).out));
		const common = { sessionMilliseconds: 20_000, elapsedMilliseconds: 667 * 30, result };
		const added = (result[0] ?? 0) + (result[1] ?? 0);
		expect(shown).toEqual([
			{ actorIndex: 0, ...common, view: { place: result[0], drawn: -1 } },
			{ actorIndex: -1, ...common, view: { place: added, drawn: -1 } },
			{ actorIndex: -2, ...common, view: { place: added, drawn: expect.any(Number) } },
		]);
	});

	it('refuses the revealed view while the session goes on', async () => {
		const { artifact } = await Effect.runPromise(startAsyncArtifact({ appDirectory: lanesWritten.appDirectory, artifactDirectory: lanesWritten.artifactDirectory, appId: APP_ID, actors: [{ type: 'person' }], countdownSeconds: 5 }));
		expect(run({ command: 'view', typed: [artifact.roomId, 'revealed'] })).toMatchObject({ exitCode: 1, err: expect.stringMatching(/^refused: /u) });
	});
});

describe('tomaton:record', () => {
	it('prints how the session was opened, each kept view with whose it is, the result, and the seeds last', () => {
		const { roomId } = start({ typed: [STEPS, STEPS, '--session-seconds', 10, ...seedsTyped(2)] });
		const lines = recordOf({ roomId });
		expect(lines[0]).toEqual({ type: 'start', actorCount: 2, sessionMilliseconds: 10_000 });
		expect(lines[1]).toEqual({ type: 'view', viewer: 0, elapsedMilliseconds: 0, view: { place: 0, drawn: -1 } });
		expect([...new Set(lines.filter(({ type }) => type === 'view').map(({ viewer }) => viewer))]).toEqual([0, 1, -1, -2]);
		expect(lines.slice(-2)).toEqual([{ type: 'end', elapsedMilliseconds: 10_020, result: expect.any(Array) }, { type: 'secret', sessionSeed: [7, 0, 0, 0], orderSeed: [7, 1, 0, 0], actorSeeds: [[7, 2, 0, 0], [7, 2, 1, 0]] }]);
	});

	it('has neither an end, nor seeds, nor a revealed view while the session goes on', async () => {
		const { artifact } = await Effect.runPromise(startAsyncArtifact({ appDirectory: lanesWritten.appDirectory, artifactDirectory: lanesWritten.artifactDirectory, appId: APP_ID, actors: [{ type: 'person' }], countdownSeconds: 5 }));
		expect(recordOf({ roomId: artifact.roomId })).toEqual([{ type: 'start', actorCount: 1, sessionMilliseconds: 20_000 }]);
	});
});
