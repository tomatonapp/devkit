/**
 * Artifacts: a room kept as a directory of its own in the folder of its
 * app, `artifact.json` and the session in `room.sqlite`, started, found by its
 * room id, sent an action, opened again and listed.
 *
 * The tests write their files in a folder of their own: a JSON directory
 * with Pick Up and its agent, `pick-up/schema`, whose app id is
 * `pick-up`, and an artifact directory for each test. Each session is
 * compared with the same session proceeded straight through with
 * `@tomatonapp/tomaton-v1`.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { type ActorAction, readTomaton, readAgent, rootSeedsOf, type Seeds, secretLineOf, seedsOf } from '@tomatonapp/tomaton-v1';
import { ActionRefused, type TomatonAction, type SessionRecord, MigrationFailed, toJsonLines, UnfitStoredSession, AUDIENCE } from '@tomatonapp/session-service';
import { Effect } from 'effect';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { letAnyoneSend, pickUp, proceededInMemory, take, taker } from '@tomatonapp/tomaton-v1/test';
import {
	type Artifact,
	DEFAULT_ARTIFACT_DIRECTORY,
	type GivenActor,
	isPlainFileName,
	isRoomId,
	listArtifacts,
	messageOfFailure,
	messageOfSessionFailure,
	NoSuchRoom,
	NotAPerson,
	NotARoomId,
	openArtifactSession,
	personNameOf,
	actorNamesOf,
	readArtifactStart,
	requireArtifact,
	requireArtifactInApp,
	requireAppId,
	sendArtifactAction,
	startArtifact,
	Unreadable,
} from '../artifacts.ts';
import { InvalidAgentOfActor } from '../../session_in_database.ts';
import { startGoingRound } from '../../test/going_round.ts';

/** The app id of the tests' JSON directory: the name of the folder it is in. */
const APP_ID = 'pick-up';
/** A room id no test opens. */
const NO_ROOM_ID = '017f22e2-79b0-7cc3-98c4-dc0c0c07398f';

/** The agent's id in the JSON directory of the tests: its file is `agents/takes.json`. */
const TAKES = 'takes';
/** An agent that fails once it is to take from a deck that cards were taken from: its file is `agents/broken.json`. */
const BROKEN = 'broken';
/** A file that is not an agent: `agents/invalid.json`. */
const INVALID = 'invalid';

const PERSON: GivenActor = { type: 'person' };
const TAKES_AGENT: GivenActor = { type: 'agent', id: TAKES };
const BROKEN_AGENT: GivenActor = { type: 'agent', id: BROKEN };
/** A person as actor 0, and the agent as actor 1. */
const ACTORS: ReadonlyArray<GivenActor> = [PERSON, TAKES_AGENT];
const AGENTS_ONLY: ReadonlyArray<GivenActor> = [TAKES_AGENT, TAKES_AGENT, TAKES_AGENT];

/** The person's first take, which leaves the agent three cards to take, and their last, which takes the two the agent leaves and ends the session. */
const FIRST_TAKE: TomatonAction = take(1);
const LAST_TAKE: TomatonAction = take(2);

/** The app id of the JSON directory whose tomaton never starts. */
const GOING_ROUND_ID = 'going-round';
/** The app id of the JSON directory of Pick Up with everyone active at once, so that one action makes no scene ready. */
const EVERYONE_ACTIVE_ID = 'everyone-active';

let folder: string;
let jsonDirectory: string;
/** A JSON directory whose tomaton's init function goes round without end (`startGoingRound`), with the agent. */
let goingRoundDirectory: string;
/** A JSON directory of Pick Up with everyone active at once, with the agent. */
let everyoneActiveDirectory: string;

/** Writes a JSON directory of `tomaton` and of each of `agents` by its id, in the folder of the app id `appId`; gives the directory. */
const writeJsonDirectory = ({ appId, tomaton, agents }: { readonly appId: string; readonly tomaton: unknown; readonly agents: Readonly<Record<string, unknown>> }): string => {
	const directory = join(folder, appId, 'schema');
	mkdirSync(join(directory, 'agents'), { recursive: true });
	writeFileSync(join(directory, 'tomaton.json'), JSON.stringify(tomaton));
	for (const [id, agent] of Object.entries(agents)) {
		writeFileSync(join(directory, 'agents', `${id}.json`), typeof agent === 'string' ? agent : JSON.stringify(agent));
	}
	return directory;
};

beforeAll(() => {
	folder = mkdtempSync(join(tmpdir(), 'tomaton-artifacts-'));
	goingRoundDirectory = writeJsonDirectory({ appId: GOING_ROUND_ID, tomaton: startGoingRound(), agents: { [TAKES]: taker() } });
	const everyoneActive = pickUp();
	letAnyoneSend(everyoneActive);
	everyoneActiveDirectory = writeJsonDirectory({ appId: EVERYONE_ACTIVE_ID, tomaton: everyoneActive, agents: { [TAKES]: taker() } });
	const broken = taker();
	broken.mainFunction.states.take.assigns[0].value = 'info.deckSize < 6 ? context.counts[9] : context.counts[0]';
	jsonDirectory = writeJsonDirectory({ appId: APP_ID, tomaton: pickUp(), agents: { [TAKES]: taker(), [BROKEN]: broken, [INVALID]: '{}' } });
});
afterAll(() => {
	rmSync(folder, { recursive: true, force: true });
});

let artifactDirectories = 0;
/** An artifact directory no test has used yet, in the test's folder. It does not exist yet. */
const newArtifactDirectory = (): string => join(folder, `artifacts-${++artifactDirectories}`);

/** The root seeds of the seeds `seedsOf` makes from `seed` for `actorCount` actors: so a test names its session by one number. */
const rootSeedsFrom = ({ seed, actorCount }: { readonly seed: number; readonly actorCount: number }): ReadonlyArray<number> => rootSeedsOf(seedsOf({ seed, actorCount }));

/** What `effect` gives, once it is done: starting an artifact makes its tables, which is not synchronous. */
const later = <Value, Failure>(effect: Effect.Effect<Value, Failure>): Promise<Value> => Effect.runPromise(effect);

/** What `effect` fails with, once it is done. */
const failureLater = <Failure>(effect: Effect.Effect<unknown, Failure>): Promise<Failure> => Effect.runPromise(Effect.flip(effect));

/** What a failed Effect failed with, run now. */
const failureOf = <Failure>(effect: Effect.Effect<unknown, Failure>): Failure => Effect.runSync(Effect.flip(effect));

/** Starts a session of Pick Up, or of the tomaton of `startedFrom`, from the root seeds of `seed`, in an artifact directory of its own; gives what `startArtifact` gave. */
const started = ({
	seed = 1,
	actors = ACTORS,
	artifactDirectory = newArtifactDirectory(),
	startedFrom = jsonDirectory,
}: { readonly seed?: number; readonly actors?: ReadonlyArray<GivenActor>; readonly artifactDirectory?: string; readonly startedFrom?: string } = {}) =>
	later(startArtifact({ jsonDirectory: startedFrom, actors, rootSeeds: rootSeedsFrom({ seed, actorCount: actors.length }), artifactDirectory }));

/** The record of an artifact's session so far, read from its file by a session opened afresh, as another process reads it. */
const recordOf = (artifact: Artifact): SessionRecord => Effect.runSync(openArtifactSession({ artifact }).pipe(Effect.flatMap(({ service }) => service.readRecord())));

/** The type of each line of an artifact's record, in order. */
const lineTypesOf = (artifact: Artifact): ReadonlyArray<string> => recordOf(artifact).map((line) => line.type);

/** The text of an artifact's file. */
const fileOf = ({ artifact, file }: { readonly artifact: Artifact; readonly file: string }): string => readFileSync(join(artifact.directory, file), 'utf8');

/** Sends actor 0's `action`, for the scene the session is at, in the session of `artifact` opened afresh. */
const sendAfresh = ({ artifact, action, actorIndex = 0, scene }: { readonly artifact: Artifact; readonly action: TomatonAction; readonly actorIndex?: number; readonly scene?: number }) =>
	openArtifactSession({ artifact }).pipe(Effect.flatMap((session) => sendArtifactAction({ session, actorIndex, action, ...(scene === undefined ? {} : { scene }) })));

/**
 * The record, as JSON Lines, of the same session proceeded straight through
 * with `@tomatonapp/tomaton-v1`: actor 0, a person, sends `actions`, one after another,
 * and the others are the agent. When they end the session, the record ends with
 * the `secret` line, as whoever keeps a session adds it.
 */
const proceededStraightThrough = ({ seed, actions, actors = ACTORS }: { readonly seed: number; readonly actions: ReadonlyArray<TomatonAction>; readonly actors?: ReadonlyArray<GivenActor> }): string =>
	Effect.runSync(
		Effect.gen(function* () {
			const tomaton = yield* readTomaton(pickUp());
			const agent = yield* readAgent({ tomaton, input: taker() });
			const seeds = seedsOf({ seed, actorCount: actors.length });
			const personActions = actions.map((action): ActorAction => ({ actorIndex: 0, action }));
			const { sequencer, recorder } = proceededInMemory({ tomaton, agents: actors.map((actor) => (actor.type === 'agent' ? agent : undefined)), seeds, personActions });
			return toJsonLines([...recorder.record, ...(sequencer.isOver ? [secretLineOf(seeds)] : [])]);
		}).pipe(Effect.orDie),
	);

describe('DEFAULT_ARTIFACT_DIRECTORY', () => {
	it('is `artifacts/` of the folder the command runs in, wherever the devkit is installed', () => {
		expect(DEFAULT_ARTIFACT_DIRECTORY).toBe(join(process.cwd(), 'artifacts'));
	});
});

describe('startArtifact', () => {
	it('starts the session, has the agents choose their actions until it waits for the person, and keeps it under a new room id in the folder of its app', async () => {
		const artifactDirectory = newArtifactDirectory();
		const { artifact, session, sceneReports } = await started({ artifactDirectory });
		expect([isRoomId(artifact.roomId), artifact.appId, artifact.directory]).toEqual([true, APP_ID, join(artifactDirectory, APP_ID, artifact.roomId)]);
		expect(sceneReports.map((sceneReport) => sceneReport.failure)).toEqual([undefined]);
		expect(Effect.runSync(session.service.readSceneStanding())).toEqual({ scene: 1, isOver: false, activeActors: [0], isSceneReady: false, actorsYetToSubmit: [0] });
	});

	it('keeps two files: artifact.json, the JSON directory as an absolute path and each actor as given, and room.sqlite, the session', async () => {
		const { artifact } = await later(startArtifact({ jsonDirectory: relative(process.cwd(), jsonDirectory), actors: ACTORS, rootSeeds: rootSeedsFrom({ seed: 7, actorCount: 2 }), artifactDirectory: newArtifactDirectory() }));
		expect(readdirSync(artifact.directory).sort()).toEqual(['artifact.json', 'room.sqlite']);
		expect(JSON.parse(fileOf({ artifact, file: 'artifact.json' }))).toEqual({ jsonDirectory, actors: ACTORS });
	});

	it('keeps the record so far, which is the record of the same session proceeded straight through', async () => {
		const { artifact } = await started();
		expect(toJsonLines(recordOf(artifact))).toBe(proceededStraightThrough({ seed: 1, actions: [] }));
	});

	it('gives each new room a room id of its own, which sorts after those of the rooms opened before it', async () => {
		const artifactDirectory = newArtifactDirectory();
		const roomIds: Array<string> = [];
		for (const seed of [1, 2, 3]) {
			roomIds.push((await started({ seed, artifactDirectory })).artifact.roomId);
		}
		expect(new Set(roomIds).size).toBe(3);
		expect([...roomIds].sort()).toEqual(roomIds);
		expect(readdirSync(join(artifactDirectory, APP_ID)).sort()).toEqual(roomIds);
	});

	it('keeps the room in the folder of the app id given, whatever the JSON directory is called, as the devkit gives the folder of its rooms', async () => {
		const artifactDirectory = newArtifactDirectory();
		const { artifact } = await later(startArtifact({ jsonDirectory, actors: ACTORS, rootSeeds: rootSeedsFrom({ seed: 1, actorCount: 2 }), artifactDirectory, appId: 'another-app' }));
		expect([artifact.appId, artifact.directory]).toEqual(['another-app', join(artifactDirectory, 'another-app', artifact.roomId)]);
	});

	it('refuses an app id given that is not a plain file name, and writes nothing', async () => {
		const artifactDirectory = newArtifactDirectory();
		const failed = await failureLater(startArtifact({ jsonDirectory, actors: ACTORS, artifactDirectory, appId: '../elsewhere' }));
		expect([failed._tag, existsSync(artifactDirectory)]).toEqual(['NoAppId', false]);
	});

	it('writes nothing when the JSON directory gives no app id, and fails saying so', async () => {
		const artifactDirectory = newArtifactDirectory();
		const failed = await failureLater(startArtifact({ jsonDirectory: '/', actors: ACTORS, artifactDirectory }));
		expect([failed._tag, existsSync(artifactDirectory)]).toEqual(['NoAppId', false]);
	});

	it('keeps no room when the tomaton does not take that many actors, and fails as the tomaton refuses', async () => {
		const artifactDirectory = newArtifactDirectory();
		const failed = await failureLater(startArtifact({ jsonDirectory, actors: [PERSON], artifactDirectory }));
		expect([failed._tag, readdirSync(join(artifactDirectory, APP_ID))]).toEqual(['Refused', []]);
	});

	it('names the file of an agent that cannot be read, and writes nothing', async () => {
		const artifactDirectory = newArtifactDirectory();
		const failed = await failureLater(startArtifact({ jsonDirectory, actors: [PERSON, TAKES_AGENT, { type: 'agent', id: 'nobody' }], artifactDirectory }));
		expect([failed._tag === 'Unreadable' && failed.file, existsSync(artifactDirectory)]).toEqual([join(jsonDirectory, 'agents', 'nobody.json'), false]);
	});

	it('names the file of an agent that is not an agent, and keeps no room', async () => {
		const artifactDirectory = newArtifactDirectory();
		const failed = await failureLater(startArtifact({ jsonDirectory, actors: [PERSON, TAKES_AGENT, { type: 'agent', id: INVALID }], artifactDirectory }));
		expect([failed._tag === 'InvalidAgentFile' && failed.file, readdirSync(join(artifactDirectory, APP_ID))]).toEqual([join(jsonDirectory, 'agents', `${INVALID}.json`), []]);
	});

	it('keeps the room under the room id given, and refuses one that is not a room id, writing nothing', async () => {
		const artifactDirectory = newArtifactDirectory();
		const { artifact } = await later(startArtifact({ jsonDirectory, actors: ACTORS, artifactDirectory, roomId: NO_ROOM_ID }));
		const failed = await failureLater(startArtifact({ jsonDirectory, actors: ACTORS, artifactDirectory, roomId: '../elsewhere' }));
		expect([artifact.directory, failed._tag, readdirSync(join(artifactDirectory, APP_ID))]).toEqual([join(artifactDirectory, APP_ID, NO_ROOM_ID), 'NotARoomId', [NO_ROOM_ID]]);
	});

	it('keeps no room when the start takes longer than a scene may, and says so', async () => {
		const artifactDirectory = newArtifactDirectory();
		const failed = await failureLater(
			startArtifact({ jsonDirectory: goingRoundDirectory, actors: AGENTS_ONLY, artifactDirectory, timeLimits: { millisecondsForScene: 100, millisecondsForAgentQuestion: 100 } }),
		);
		expect([messageOfFailure(failed), readdirSync(join(artifactDirectory, GOING_ROUND_ID))]).toEqual(['the start of the session took more than 0.1 seconds', []]);
	});

	it('keeps the artifact all the same when the agents fail, with what was applied before, and gives the scene report that says the session failed', async () => {
		const { artifact, session, sceneReports } = await started({ actors: [BROKEN_AGENT, BROKEN_AGENT, BROKEN_AGENT] });
		expect(sceneReports.at(-1)?.failure).toMatchObject({ type: 'actor', actorIndex: 1 });
		expect([Effect.runSync(session.service.isOver()), lineTypesOf(artifact)]).toEqual([true, ['start', 'scene', 'failed', 'secret']]);
	});
});

describe('the seeds of a session', () => {
	it('are in no line of the record while the session goes on, and in no file but room.sqlite', async () => {
		const { artifact } = await started({ seed: 4 });
		await later(sendAfresh({ artifact, action: FIRST_TAKE }));
		expect(lineTypesOf(artifact)).toEqual(['start', 'scene', 'scene']);
		expect(Object.keys(JSON.parse(fileOf({ artifact, file: 'artifact.json' })))).toEqual(['jsonDirectory', 'actors']);
	});

	it('are each drawn on its own when no root seeds are given: four numbers each, made from no one number, and drawn again for every room', async () => {
		const artifactDirectory = newArtifactDirectory();
		const seedsOfRoom = async (): Promise<Seeds | undefined> => {
			const { artifact } = await later(startArtifact({ jsonDirectory, actors: AGENTS_ONLY, artifactDirectory }));
			const secret = recordOf(artifact).at(-1);
			return secret?.type === 'secret' ? secret : undefined;
		};
		const seeds = await seedsOfRoom();
		const all = seeds === undefined ? [] : [seeds.sessionSeed, seeds.orderSeed, ...seeds.actorSeeds];
		expect([all.length, all.every((seed) => seed.length === 4), new Set(all.map((seed) => seed.join(' '))).size]).toEqual([5, true, 5]);
		expect(await seedsOfRoom()).not.toEqual(seeds);
	});

	it("are added as the record's last line, right after the end, when the person's action ends the session", async () => {
		const { artifact } = await started({ seed: 4 });
		await later(sendAfresh({ artifact, action: FIRST_TAKE }));
		await later(sendAfresh({ artifact, action: LAST_TAKE }));
		const record = recordOf(artifact);
		expect(record.slice(-2).map((line) => line.type)).toEqual(['end', 'secret']);
		expect(record.at(-1)).toEqual(secretLineOf(seedsOf({ seed: 4, actorCount: 2 })));
	});

	it('are added once only: an action sent after the session is over is refused, for whatever scene, and adds no line', async () => {
		const { artifact } = await started({ seed: 4 });
		await later(sendAfresh({ artifact, action: FIRST_TAKE }));
		await later(sendAfresh({ artifact, action: LAST_TAKE }));
		const record = recordOf(artifact);
		expect(await failureLater(sendAfresh({ artifact, action: LAST_TAKE }))).toMatchObject({ _tag: 'ActionRefused', reason: 'session_over' });
		expect(await failureLater(sendAfresh({ artifact, action: LAST_TAKE, scene: 1 }))).toMatchObject({ _tag: 'ActionRefused', reason: 'session_over' });
		expect(recordOf(artifact)).toEqual(record);
	});

	it('are added after the end by startArtifact, when the agents take the session to its end', async () => {
		const { artifact } = await started({ seed: 6, actors: AGENTS_ONLY });
		expect(lineTypesOf(artifact).slice(-2)).toEqual(['end', 'secret']);
		expect(recordOf(artifact).filter((line) => line.type === 'secret')).toEqual([secretLineOf(seedsOf({ seed: 6, actorCount: 3 }))]);
	});

	it('are cut from the root seeds given, in order, so that root seeds read back from a secret line give the same session again', async () => {
		const ended = await started({ seed: 6, actors: AGENTS_ONLY });
		const secret = recordOf(ended.artifact).at(-1);
		const rootSeeds = secret?.type === 'secret' ? rootSeedsOf(secret) : [];
		const { artifact } = await later(startArtifact({ jsonDirectory, actors: AGENTS_ONLY, rootSeeds, artifactDirectory: newArtifactDirectory() }));
		expect(recordOf(artifact)).toEqual(recordOf(ended.artifact));
		expect(toJsonLines(recordOf(artifact))).toBe(proceededStraightThrough({ seed: 6, actions: [], actors: AGENTS_ONLY }));
	});

	it('refuse root seeds that are not four for each seed of the session, and nothing is written', async () => {
		const artifactDirectory = newArtifactDirectory();
		const failed = await failureLater(startArtifact({ jsonDirectory, actors: ACTORS, rootSeeds: rootSeedsFrom({ seed: 1, actorCount: 3 }), artifactDirectory }));
		expect(messageOfFailure(failed)).toBe('refused: a session of 2 actors has 4 seeds of 4 numbers, so 16 root seeds, and 20 were given');
		expect(existsSync(artifactDirectory)).toBe(false);
	});

	it('are added after the failure when the agents fail: a session that failed is over', async () => {
		const { artifact } = await started({ seed: 2, actors: [BROKEN_AGENT, BROKEN_AGENT, BROKEN_AGENT] });
		expect(recordOf(artifact).at(-1)).toEqual(secretLineOf(seedsOf({ seed: 2, actorCount: 3 })));
	});
});

describe('sendArtifactAction', () => {
	it('submits the action for the scene the session is at, performs the scene once it is ready, proceeds the session with the agents, and keeps the record of the session proceeded straight through', async () => {
		const { artifact, session } = await started({ seed: 4 });
		const submitted = Effect.runSync(sendArtifactAction({ session, actorIndex: 0, action: FIRST_TAKE }));
		expect([submitted.isSceneReady, submitted.sceneReports.length, submitted.liveSessions]).toEqual([true, 2, []]);
		expect(Effect.runSync(session.service.readSceneStanding())).toMatchObject({ scene: 3, actorsYetToSubmit: [0] });
		Effect.runSync(sendArtifactAction({ session, actorIndex: 0, scene: 3, action: LAST_TAKE }));
		expect(toJsonLines(recordOf(artifact))).toBe(proceededStraightThrough({ seed: 4, actions: [FIRST_TAKE, LAST_TAKE] }));
	});

	it('keeps the same session when it is opened afresh for every action, as the command line opens it', async () => {
		const { artifact } = await started({ seed: 5 });
		await later(sendAfresh({ artifact, action: FIRST_TAKE }));
		await later(sendAfresh({ artifact, action: LAST_TAKE }));
		expect(toJsonLines(recordOf(artifact))).toBe(proceededStraightThrough({ seed: 5, actions: [FIRST_TAKE, LAST_TAKE] }));
	});

	it('gives the live session of each listener in the scene report of each scene performed, with the views it brought', async () => {
		const { session } = await started({ seed: 4 });
		const before = Effect.runSync(session.service.readLiveSession(0));
		const submitted = Effect.runSync(sendArtifactAction({ session, actorIndex: 0, action: FIRST_TAKE, listeners: [0, AUDIENCE] }));
		expect(submitted.sceneReports.map((sceneReport) => sceneReport.liveSessions.map(({ actorIndex }) => actorIndex))).toEqual([
			[0, AUDIENCE],
			[0, AUDIENCE],
		]);
		const after = Effect.runSync(session.service.readLiveSession(0));
		expect([...before.views, ...submitted.sceneReports.flatMap((sceneReport) => sceneReport.liveSessions[0]?.views ?? [])]).toEqual(after.views);
	});

	it('gives, after the scene reports, the live session of each listener as the session stands once its agents chose their actions: the scene report named them among the actors awaited, and this does not', async () => {
		const { session } = await started({ seed: 4 });
		const submitted = Effect.runSync(sendArtifactAction({ session, actorIndex: 0, action: FIRST_TAKE, listeners: [0] }));
		const [after] = submitted.liveSessions;
		expect([submitted.sceneReports[0]?.liveSessions[0]?.awaitedActors, after?.awaitedActors, after?.views]).toEqual([[1], [0], []]);
	});

	it("gives, when no scene is ready, the live session of each listener as it stands, with no views: who submitted, and whom the scene waits for", async () => {
		const { session } = await started({ seed: 4, actors: [PERSON, TAKES_AGENT, PERSON], startedFrom: everyoneActiveDirectory });
		const submitted = Effect.runSync(sendArtifactAction({ session, actorIndex: 0, action: FIRST_TAKE, listeners: [0, 2] }));
		expect([submitted.isSceneReady, submitted.sceneReports]).toEqual([false, []]);
		expect(submitted.liveSessions.map(({ actorIndex, views, submittedAction, awaitedActors }) => ({ actorIndex, views, submittedAction, awaitedActors }))).toEqual([
			{ actorIndex: 0, views: [], submittedAction: FIRST_TAKE, awaitedActors: [2] },
			{ actorIndex: 2, views: [], submittedAction: undefined, awaitedActors: [2] },
		]);
	});

	it('refuses an action for a scene that has passed, an agent actor, and an index that is no actor, and writes nothing', async () => {
		const { artifact, session } = await started();
		Effect.runSync(sendArtifactAction({ session, actorIndex: 0, action: FIRST_TAKE }));
		const record = recordOf(artifact);
		const refusals = [
			failureOf(sendArtifactAction({ session, actorIndex: 0, scene: 1, action: LAST_TAKE })),
			failureOf(sendArtifactAction({ session, actorIndex: 1, action: LAST_TAKE })),
			failureOf(sendArtifactAction({ session, actorIndex: 5, action: LAST_TAKE })),
		];
		expect(refusals.map((failed) => (failed._tag === 'ActionRefused' ? failed.reason : failed._tag))).toEqual(['scene_passed', 'NotAPerson', 'not_an_actor']);
		expect(recordOf(artifact)).toEqual(record);
	});
});

describe('openArtifactSession', () => {
	it("opens an artifact's session from its file: what an actor, or the audience, is shown and may do now", async () => {
		const { artifact } = await started();
		await later(sendAfresh({ artifact, action: FIRST_TAKE }));
		const { service } = Effect.runSync(openArtifactSession({ artifact }));
		const live = Effect.runSync(service.readLiveSession(0));
		// What the start showed actor 0, then what the person's take showed, then the agent's.
		expect([live.views.length, live.scene, live.isActive, live.info, 'submittedAction' in live, live.awaitedActors]).toEqual([
			3,
			3,
			true,
			{ isCurrentActor: true, deckSize: 2, myScore: expect.any(Number) },
			false,
			[0],
		]);
		const audienceLiveSession = Effect.runSync(service.readLiveSession(AUDIENCE));
		expect([audienceLiveSession.actorIndex, audienceLiveSession.isActive, 'info' in audienceLiveSession]).toEqual([AUDIENCE, false, false]);
	});

	it('reads no artifact.json: an artifact without one is opened all the same', async () => {
		const { artifact } = await started();
		rmSync(join(artifact.directory, 'artifact.json'));
		expect(Effect.runSync(openArtifactSession({ artifact }).pipe(Effect.flatMap(({ service }) => service.readSceneStanding()))).scene).toBe(1);
	});

	it('fails, naming room.sqlite, for an artifact that has none, as a room kept before rooms were databases', async () => {
		const { artifact } = await started();
		rmSync(join(artifact.directory, 'room.sqlite'));
		const failed = failureOf(openArtifactSession({ artifact }));
		expect([failed._tag, failed._tag === 'Unreadable' && failed.file, existsSync(join(artifact.directory, 'room.sqlite'))]).toEqual(['Unreadable', join(artifact.directory, 'room.sqlite'), false]);
	});
});

describe('readArtifactStart', () => {
	it('reads who takes part and where the tomaton was read from', async () => {
		const { artifact } = await started();
		expect(Effect.runSync(readArtifactStart(artifact))).toEqual({ jsonDirectory, actors: ACTORS });
	});

	it('is nothing for an artifact made before artifact.json was written', async () => {
		const { artifact } = await started();
		rmSync(join(artifact.directory, 'artifact.json'));
		expect(Effect.runSync(readArtifactStart(artifact))).toBeUndefined();
	});

	it('fails on an artifact.json that does not say who takes part', async () => {
		const { artifact } = await started();
		writeFileSync(join(artifact.directory, 'artifact.json'), JSON.stringify({ seeds: 'one' }));
		expect(failureOf(readArtifactStart(artifact))._tag).toBe('InvalidStartFile');
	});
});

describe('personNameOf and actorNamesOf', () => {
	it('name a person and an agent by their actor number, counted from 1', () => {
		expect(personNameOf(0)).toBe('Actor 1');
		expect(actorNamesOf([TAKES_AGENT, PERSON, BROKEN_AGENT])).toEqual(['Agent 1', 'Actor 2', 'Agent 3']);
	});
});

describe('requireAppId', () => {
	it.each([
		['the name of the folder a JSON directory named schema is in', '/home/a/apps/some-app/schema', 'some-app'],
		['the same, written with a slash at its end', '/home/a/apps/some-app/schema/', 'some-app'],
		["the JSON directory's own name when it is not named schema", '/tmp/series/plain-pick-up', 'plain-pick-up'],
	])('is %s', (_label, given, appId) => {
		expect(Effect.runSync(requireAppId(given))).toBe(appId);
	});

	it.each(['/', '/schema'])('fails for %s, which gives no name a folder could have', (given) => {
		expect(failureOf(requireAppId(given))).toMatchObject({ _tag: 'NoAppId', jsonDirectory: given });
	});
});

/** Words that are not room ids, each refused before it is joined to a path. */
const NOT_ROOM_IDS = ['1', '..', `../${NO_ROOM_ID}`, `${APP_ID}/${NO_ROOM_ID}`, NO_ROOM_ID.toUpperCase()];

describe('requireArtifact', () => {
	it("finds the artifact of a room id in whichever app's folder holds it", async () => {
		const artifactDirectory = newArtifactDirectory();
		mkdirSync(join(artifactDirectory, 'another-app', '017f22e2-79b0-7cc3-98c4-dc0c0c073990'), { recursive: true });
		const { artifact } = await started({ artifactDirectory });
		expect(Effect.runSync(requireArtifact({ artifactDirectory, roomId: artifact.roomId }))).toEqual(artifact);
	});

	it('fails when no app of the artifact directory has a room of that id, or there is no artifact directory', async () => {
		const { artifact } = await started();
		const artifactDirectory = join(artifact.directory, '..', '..');
		expect(failureOf(requireArtifact({ artifactDirectory, roomId: NO_ROOM_ID }))).toEqual(new NoSuchRoom({ roomId: NO_ROOM_ID, directory: artifactDirectory }));
		expect(failureOf(requireArtifact({ artifactDirectory: newArtifactDirectory(), roomId: NO_ROOM_ID }))._tag).toBe('NoSuchRoom');
	});

	it('fails when the folders of several apps hold a room of that id, as only a copy by hand can make them', async () => {
		const { artifact } = await started();
		const artifactDirectory = join(artifact.directory, '..', '..');
		cpSync(artifact.directory, join(artifactDirectory, 'copied-app', artifact.roomId), { recursive: true });
		expect(failureOf(requireArtifact({ artifactDirectory, roomId: artifact.roomId }))).toMatchObject({ _tag: 'RoomOfSeveralApps', roomId: artifact.roomId, appIds: expect.arrayContaining([APP_ID, 'copied-app']) });
	});

	it.each(NOT_ROOM_IDS)('refuses "%s", which is not a room id, before it is joined to a path', (written) => {
		expect(failureOf(requireArtifact({ artifactDirectory: newArtifactDirectory(), roomId: written }))).toEqual(new NotARoomId({ written }));
	});
});

describe('requireArtifactInApp', () => {
	it("finds the artifact of a room id in the app's folder", async () => {
		const { artifact } = await started();
		expect(Effect.runSync(requireArtifactInApp({ artifactDirectory: join(artifact.directory, '..', '..'), appId: APP_ID, roomId: artifact.roomId }))).toEqual(artifact);
	});

	it("fails for a room of another app, which is not in the app's folder", async () => {
		const { artifact } = await started();
		const artifactDirectory = join(artifact.directory, '..', '..');
		expect(failureOf(requireArtifactInApp({ artifactDirectory, appId: 'another-app', roomId: artifact.roomId }))).toEqual(
			new NoSuchRoom({ roomId: artifact.roomId, directory: join(artifactDirectory, 'another-app') }),
		);
	});

	it.each(NOT_ROOM_IDS)('refuses "%s", which is not a room id, before it is joined to a path', (written) => {
		expect(failureOf(requireArtifactInApp({ artifactDirectory: newArtifactDirectory(), appId: APP_ID, roomId: written }))).toEqual(new NotARoomId({ written }));
	});
});

describe('listArtifacts', () => {
	it("lists every artifact of the app's folder in the order the rooms were opened, with who takes part in it, and none for one with no artifact.json, or one that cannot be read", async () => {
		const artifactDirectory = newArtifactDirectory();
		const actors = [ACTORS, AGENTS_ONLY, ACTORS];
		const roomIds: Array<string> = [];
		for (const given of actors) {
			roomIds.push((await started({ actors: given, artifactDirectory })).artifact.roomId);
		}
		rmSync(join(artifactDirectory, APP_ID, roomIds[1] ?? '', 'artifact.json'));
		writeFileSync(join(artifactDirectory, APP_ID, roomIds[2] ?? '', 'artifact.json'), '{');
		const listed = Effect.runSync(listArtifacts({ artifactDirectory, appId: APP_ID }));
		expect(listed.map(({ artifact, start }) => [artifact.roomId, start?.actors])).toEqual([
			[roomIds[0], ACTORS],
			[roomIds[1], undefined],
			[roomIds[2], undefined],
		]);
		expect(listed[0]?.artifact).toEqual({ appId: APP_ID, roomId: roomIds[0], directory: join(artifactDirectory, APP_ID, roomIds[0] ?? '') });
	});

	it("lists no name of the app's folder that is not a room id, and no room of another app", async () => {
		const artifactDirectory = newArtifactDirectory();
		const { artifact } = await started({ artifactDirectory });
		mkdirSync(join(artifactDirectory, APP_ID, 'notes'));
		mkdirSync(join(artifactDirectory, 'another-app', NO_ROOM_ID), { recursive: true });
		expect(Effect.runSync(listArtifacts({ artifactDirectory, appId: APP_ID })).map((listed) => listed.artifact.roomId)).toEqual([artifact.roomId]);
	});

	it('lists none in a folder that is missing', () => {
		expect(Effect.runSync(listArtifacts({ artifactDirectory: newArtifactDirectory(), appId: APP_ID }))).toEqual([]);
	});
});

describe('isPlainFileName', () => {
	it('takes a name with no path in it, and not . or ..', () => {
		expect(['takes', 'a.b', '', '.', '..', '../takes', 'a/b'].map(isPlainFileName)).toEqual([true, true, false, false, false, false, false]);
	});
});

describe('messageOfFailure', () => {
	it('says what a room id is, for one that is not, and where a room of a room id was looked for', () => {
		expect(messageOfFailure(new NotARoomId({ written: '../1' }))).toBe('"../1" is not a room id: a room id is a UUID version 7, given in full and in lowercase, such as 017f22e2-79b0-7cc3-98c4-dc0c0c07398f');
		expect(messageOfFailure(new NoSuchRoom({ roomId: NO_ROOM_ID, directory: 'artifacts' }))).toBe(`there is no room ${NO_ROOM_ID} in artifacts`);
	});

	it('names the file that cannot be read, and why', () => {
		expect(messageOfFailure(new Unreadable({ file: 'a/tomaton.json', reason: 'no such file' }))).toBe('a/tomaton.json: cannot be read (no such file)');
	});

	it("says what the session service refused, in the refusal's own words", () => {
		expect(messageOfFailure(new ActionRefused({ reason: 'not_active', message: 'actor 2 is not active now' }))).toBe('refused: actor 2 is not active now');
	});

	it("refuses a person's action sent as an agent actor, and names the actor whose agent the room keeps is invalid", () => {
		expect(messageOfFailure(new NotAPerson({ actorIndex: 1 }))).toBe('refused: actor 1 is an agent, which sends its own actions');
		expect(messageOfFailure(new InvalidAgentOfActor({ actorIndex: 2, reasons: [{ path: 'mainFunction', message: 'no states' }] }))).toBe('the agent of actor 2 is invalid\n  mainFunction: no states');
	});

	it("says that the room's database could not be made, or holds what is not kept there", () => {
		expect(messageOfFailure(new MigrationFailed({ message: 'disk full' }))).toBe("the room's room.sqlite could not be made: disk full");
		expect(messageOfFailure(new UnfitStoredSession({ table: 'session_standing', message: 'no row' }))).toBe("the room's room.sqlite holds in session_standing what is not kept there: no row");
	});
});

describe('messageOfSessionFailure', () => {
	it("says why a session failed: the tomaton's rules, an actor's agent, or the scene limit", () => {
		expect(messageOfSessionFailure({ type: 'tomaton', path: '/mainFunction', message: 'no' })).toBe('the tomaton failed at /mainFunction: no');
		expect(messageOfSessionFailure({ type: 'tomaton', path: '', message: 'the scene took more than 3 seconds' })).toBe('the tomaton failed: the scene took more than 3 seconds');
		expect(messageOfSessionFailure({ type: 'actor', actorIndex: 2, path: '/mainFunction/states/a', message: 'no' })).toBe('the agent of actor 2 failed at /mainFunction/states/a: no');
		expect(messageOfSessionFailure({ type: 'actor', actorIndex: 2, path: '', message: 'no' })).toBe('the agent of actor 2 failed: no');
		expect(messageOfSessionFailure({ type: 'scene_limit', sceneLimit: 9 })).toBe('the session reached its limit of 9 scenes');
	});
});
