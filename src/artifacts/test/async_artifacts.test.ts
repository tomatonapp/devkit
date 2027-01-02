/** An async room's artifact: started with its length and its countdown, opened again from the last second kept, and the agents that are frozen kept with it. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Effect } from 'effect';
import { afterAll, describe, expect, it } from 'vitest';
import { FAILS, startOfLanesGoingRound, STEPS, writeLanes } from '../../test/async_apps.ts';
import { performTickWithAgents, proceedAsyncSession } from '../../async_session_in_database.ts';
import { rootSeedsFrom } from '../../test/root_seeds.ts';
import { APP_ID, writePickUp } from '../../test/test_app.ts';
import { type GivenActor, listArtifacts, messageOfFailure, readArtifactStart } from '../artifacts.ts';
import { keepFrozenAgents, openAsyncArtifactSession, startAsyncArtifact } from '../async_artifacts.ts';

const written = writeLanes({ name: 'async-artifacts' });
const goingRound = writeLanes({ name: 'async-artifacts-going-round', app: startOfLanesGoingRound() });
const pickUp = writePickUp('async-artifacts-sync');
afterAll(() => {
	for (const app of [written, goingRound, pickUp]) {
		app.remove();
	}
});

const PERSON: GivenActor = { type: 'person' };
const agentOf = (agentNumber: number): GivenActor => ({ type: 'agent', id: String(agentNumber) });
const ACTORS: ReadonlyArray<GivenActor> = [PERSON, agentOf(STEPS), agentOf(FAILS)];

const { appDirectory, artifactDirectory, roomsDirectory } = written;

/** The Effect that starts a room of Lanes, or of what `changes` say. */
const starting = (changes: Partial<Parameters<typeof startAsyncArtifact>[0]> = {}) =>
	startAsyncArtifact({ appDirectory, actors: ACTORS, artifactDirectory, appId: APP_ID, countdownSeconds: 5, rootSeeds: rootSeedsFrom({ seed: 1, actorCount: (changes.actors ?? ACTORS).length }), ...changes });

const started = (changes?: Parameters<typeof starting>[0]) => Effect.runPromise(starting(changes));

/** Why `changes` are refused, in words. */
const refusalOf = async (changes: Parameters<typeof starting>[0]) => messageOfFailure(await Effect.runPromise(Effect.flip(starting(changes))));

describe('startAsyncArtifact', () => {
	it('keeps the type, the length, the countdown and who takes part in artifact.json, and a session that has not begun', async () => {
		const { artifact, start, session } = await started({ sessionSeconds: 12, countdownSeconds: 7 });
		const actors = [PERSON, { ...agentOf(STEPS), config: {} }, { ...agentOf(FAILS), config: {} }];
		const expected = { type: 'async', appDirectory, config: {}, actors, sessionSeconds: 12, countdownSeconds: 7, frozenAgents: [] };
		expect([start, JSON.parse(readFileSync(join(artifact.directory, 'artifact.json'), 'utf8')), Effect.runSync(readArtifactStart(artifact))]).toEqual([expected, expected, expected]);
		expect(Effect.runSync(session.service.readStanding())).toEqual({ elapsedMilliseconds: 0, sessionMilliseconds: 12_000, isOver: false });
	});

	it("lasts the manifest's longest when no length is given, and takes its shortest", async () => {
		const lengths = await Promise.all([started(), started({ sessionSeconds: 10 })]);
		expect(lengths.map(({ start }) => start.sessionSeconds)).toEqual([20, 10]);
	});

	it.each([9, 21, 10.5])('refuses a length of %s seconds, and keeps nothing', async (sessionSeconds) => {
		const before = Effect.runSync(listArtifacts({ artifactDirectory, appId: APP_ID })).length;
		expect(await refusalOf({ sessionSeconds })).toBe(`refused: a session of this app lasts a whole number from 10 to 20 seconds, not ${sessionSeconds}`);
		expect(Effect.runSync(listArtifacts({ artifactDirectory, appId: APP_ID })).length).toBe(before);
	});

	it('refuses a sync app, and more actors than the app takes', async () => {
		expect(await refusalOf({ appDirectory: pickUp.appDirectory })).toBe('refused: this app is a sync one, whose session goes scene by scene: it is given no length and no countdown');
		expect(await refusalOf({ actors: [PERSON, PERSON, PERSON, PERSON, PERSON] })).toBe('refused: this app takes 1 to 4 actors, not 5');
	});

	it('keeps nothing of a session whose start takes too long', async () => {
		const failure = await refusalOf({
			appDirectory: goingRound.appDirectory,
			artifactDirectory: goingRound.artifactDirectory,
			timeLimits: { millisecondsForStart: 100, millisecondsForTick: 100, millisecondsForAgentQuestion: 100 },
		});
		expect([failure, Effect.runSync(listArtifacts({ artifactDirectory: goingRound.artifactDirectory, appId: APP_ID }))]).toEqual(['the start of the session took more than 0.1 seconds', []]);
	});
});

describe('openAsyncArtifactSession and keepFrozenAgents', () => {
	it('open the session from the last second kept, an agent that was frozen still so', async () => {
		const { artifact, start, session } = await started();
		const failures = [];
		for (let tick = 0; tick < 40; tick += 1) {
			failures.push(...Effect.runSync(performTickWithAgents(session)).agentAnswers.flatMap(({ failure }) => (failure === undefined ? [] : [failure])));
		}
		const after = Effect.runSync(keepFrozenAgents({ artifact, start, frozenAgents: failures }));
		expect(after.frozenAgents).toEqual([{ actorIndex: 2, path: 'states.start.assigns[1].value', message: expect.any(String) }]);
		expect(Effect.runSync(readArtifactStart(artifact))).toEqual(after);
		const resumed = Effect.runSync(openAsyncArtifactSession({ artifact, start: after }));
		expect(Effect.runSync(resumed.service.readStanding()).elapsedMilliseconds).toBe(990);
		expect(Effect.runSync(proceedAsyncSession(resumed)).agentFailures).toEqual([]);
	});

	it('keep its rooms beside the others of the app', async () => {
		const { artifact } = await started();
		expect(existsSync(join(roomsDirectory, artifact.roomId, 'room.sqlite'))).toBe(true);
	});
});
