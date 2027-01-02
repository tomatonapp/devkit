/** The proxy: what a page sends, read; and a room opened, read and taken part in, over the artifacts of the app's rooms folder and their sessions. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Effect, Option, Schema } from 'effect';
import { afterAll, describe, expect, it } from 'vitest';
import { take } from '@tomatonapp/tomaton-app/test';
import { AUDIENCE, REVEALED } from '@tomatonapp/session-service';
import { type ArtifactFailure, MAX_ROOT_SEED } from '../../../artifacts/artifacts.ts';
import { rootSeedsFrom, secretLineFrom } from '../../../test/root_seeds.ts';
import { writeLanes } from '../../../test/async_apps.ts';
import { APP_ID, writePickUp } from '../../../test/test_app.ts';
import { OpenSessions } from '../open_sessions.ts';
import {
	asksForClock,
	failingInWords,
	findRoom,
	type InvalidRequest,
	isPersonOrAudience,
	listRooms,
	type NewRoom,
	type Outcome,
	openAsyncRoom,
	openRoom,
	outcomeOf,
	readNewRoom,
	readNewRoomClock,
	readRoomView,
	readSentAction,
	roomsFolderOf,
	sendRoomAction,
	ShownActorIndexFromQuery,
} from '../proxy.ts';

const pickUpApp = writePickUp('proxy');
afterAll(pickUpApp.remove);
const rooms = roomsFolderOf({ artifactDirectory: pickUpApp.artifactDirectory, appId: APP_ID });
const { appDirectory } = pickUpApp;
const AGENT_IDS = ['0', '1'];

/** What `read` gives, read now: its value, or why what was sent is refused. */
const readNow = <A>(read: Effect.Effect<A, InvalidRequest>): Outcome<A> =>
	Effect.runSync(read.pipe(Effect.map((value): Outcome<A> => ({ value })), Effect.catchTag('InvalidRequest', ({ message }) => Effect.succeed<Outcome<A>>({ message }))));

describe('readNewRoom', () => {
	it('takes a person and an agent of the app for each place, and root seeds, however many: the session says how many it takes when the room is opened', () => {
		expect(readNow(readNewRoom({ body: { actors: [{ type: 'person', name: 'Ann' }, { type: 'agent', id: '1', extra: true }], rootSeeds: [7, 0, MAX_ROOT_SEED] }, agentIds: AGENT_IDS }))).toEqual({
			value: { actors: [{ type: 'person' }, { type: 'agent', id: '1' }], rootSeeds: [7, 0, MAX_ROOT_SEED] },
		});
	});

	it('takes no root seeds, for root seeds drawn at random', () => {
		expect(readNow(readNewRoom({ body: { actors: [{ type: 'agent', id: '0' }] }, agentIds: AGENT_IDS }))).toEqual({ value: { actors: [{ type: 'agent', id: '0' }], rootSeeds: undefined } });
	});

	it('takes the config of the app and of an agent actor as they were sent, whatever they are: whether one fits is said when the room is opened', () => {
		expect(readNow(readNewRoom({ body: { actors: [{ type: 'agent', id: '0', config: { depth: 2 } }], config: null }, agentIds: AGENT_IDS }))).toEqual({
			value: { actors: [{ type: 'agent', id: '0', config: { depth: 2 } }], config: null, rootSeeds: undefined },
		});
	});

	it('refuses no actors, an actor that is neither, an agent the app does not have, and root seeds that are not a list of 32-bit numbers', () => {
		expect(readNow(readNewRoom({ body: { actors: [] }, agentIds: AGENT_IDS })).message).toBe('a room needs an actor for each place');
		expect(readNow(readNewRoom({ body: { actors: [{ type: 'robot' }] }, agentIds: AGENT_IDS })).message).toBe("place 1 needs a person, or one of the app's agents");
		expect(readNow(readNewRoom({ body: { actors: [{ type: 'agent', id: '../x' }] }, agentIds: AGENT_IDS })).message).toContain('place 1');
		for (const rootSeeds of [7, '7', null, [MAX_ROOT_SEED + 1], [-1], [1.5], ['1'], [null]]) {
			expect(readNow(readNewRoom({ body: { actors: [{ type: 'agent', id: '0' }], rootSeeds }, agentIds: AGENT_IDS })).message).toBe(
				`the root seeds are whole numbers from 0 to ${MAX_ROOT_SEED}, four for each seed of the session, or none to draw them at random`,
			);
		}
	});
});

describe('readSentAction', () => {
	it('takes the actor, the scene and the action, nothing else', () => {
		expect(readNow(readSentAction({ actorIndex: 1, scene: 3, action: { count: 2 }, room: 'elsewhere' }))).toEqual({ value: { actorIndex: 1, scene: 3, action: { count: 2 } } });
	});

	it('refuses an action that is not a JSON object, and one with no actor or scene', () => {
		for (const action of [undefined, null, 'READY', 3, [2]]) {
			expect(readNow(readSentAction({ actorIndex: 1, scene: 3, action })).message, JSON.stringify(action)).toBe('an action is a JSON object');
		}
		expect(readNow(readSentAction({ actorIndex: -1, scene: 3, action: { count: 2 } })).message).toContain('index of its actor');
		// Scenes are counted from 1: a scene 0 is no scene an action is sent for.
		expect(readNow(readSentAction({ actorIndex: 1, scene: 0, action: { count: 2 } })).message).toContain('the scene it was sent for');
	});
});

describe('ShownActorIndexFromQuery', () => {
	it("reads an actor's index, -1 for the audience, or -2 for the revealed views, and nothing else", () => {
		const read = Schema.decodeUnknownOption(ShownActorIndexFromQuery);
		expect(['0', '2', '-1', '-2', ' 3 '].map((actor) => Option.getOrUndefined(read(actor)))).toEqual([0, 2, AUDIENCE, REVEALED, 3]);
		for (const actor of ['', ' ', '-3', '1.5', 'Ann', '1e400', null, undefined]) {
			expect(Option.isNone(read(actor)), String(actor)).toBe(true);
		}
	});
});

describe('failingInWords', () => {
	it('puts what an operation fails with, and what it dies with, in words', () => {
		const messageOf = (effect: Effect.Effect<unknown, never> | ReturnType<typeof findRoom>) =>
			Effect.runSync(failingInWords(effect).pipe(Effect.flip, Effect.map(({ message }) => message)));
		expect(messageOf(findRoom({ rooms, roomId: '../../etc' }))).toContain('is not a room id');
		expect(messageOf(Effect.die(new Error('the disk is gone')))).toBe('something went wrong: the disk is gone');
	});
});

/** The room `newRoom` opens, or why it was not opened, in words: opening a room makes its tables, which is not synchronous. */
const openedRoom = (newRoom: NewRoom): Promise<Outcome<Effect.Success<ReturnType<typeof openRoom>>>> =>
	Effect.runPromise(
		failingInWords(openRoom({ rooms, appDirectory, newRoom })).pipe(
			Effect.map((value): Outcome<Effect.Success<ReturnType<typeof openRoom>>> => ({ value })),
			Effect.catchTag('RoomOperationFailed', ({ message }) => Effect.succeed({ message })),
		),
	);

/** The outcome of `effect`, run now: what a room's session does with no time limit never waits. */
const outcomeNow = <Value, Failure extends ArtifactFailure>(effect: Effect.Effect<Value, Failure>): Outcome<Value> =>
	Effect.runSync(outcomeOf(effect));

/** The record of an opened room's session, so far. */
const recordOf = (opened: Outcome<Effect.Success<ReturnType<typeof openRoom>>>) => Effect.runSync(opened.value?.session.service.readRecord() ?? Effect.succeed([]));

const AGENTS_ONLY: NewRoom['actors'] = [{ type: 'agent', id: '0' }, { type: 'agent', id: '0' }, { type: 'agent', id: '0' }];

describe('the rooms', async () => {
	const opened = await openedRoom({ actors: [{ type: 'person' }, { type: 'agent', id: '0' }], rootSeeds: rootSeedsFrom({ seed: 3, actorCount: 2 }) });
	const roomId = opened.value?.artifact.roomId ?? '';
	const sessions = new OpenSessions();

	it("opens a room in the app's rooms folder, whatever the app's folder is called, with its session in a database of its own", () => {
		expect(opened.message).toBeUndefined();
		expect(['artifact.json', 'room.sqlite'].map((file) => existsSync(join(pickUpApp.roomsDirectory, roomId, file)))).toEqual([true, true]);
		expect(opened.value?.sceneReports.length).toBeGreaterThan(0);
	});

	it('finds the room, lists it, and reads what an actor is shown', () => {
		const room = outcomeNow(findRoom({ rooms, roomId }));
		expect(room.value?.start.actors).toEqual([{ type: 'person' }, { type: 'agent', id: '0', config: {} }]);
		expect(outcomeNow(listRooms(rooms)).value?.map(({ artifact }) => artifact.roomId)).toEqual([roomId]);
		const session = outcomeNow(sessions.sessionOf(room.value?.artifact ?? { appId: '', roomId: '', directory: '' })).value;
		const view = outcomeNow(readRoomView({ session: session ?? missingSession(), actorIndex: 0 }));
		expect(view.value?.actorIndex).toBe(0);
		expect([view.value?.isActive, view.value?.info]).toEqual([true, { isCurrentActor: true, deckSize: 6, myScore: 0 }]);
	});

	it("submits a person's action, and the session is proceeded by its agents, giving the live session of each listener in each scene report, with what it brought", () => {
		const artifact = outcomeNow(findRoom({ rooms, roomId })).value?.artifact ?? { appId: '', roomId: '', directory: '' };
		const session = outcomeNow(sessions.sessionOf(artifact)).value ?? missingSession();
		const view = outcomeNow(readRoomView({ session, actorIndex: 0 })).value;
		const taken = outcomeNow(sendRoomAction({ session, actorIndex: 0, scene: view?.scene ?? 1, action: take(1), listeners: [0, AUDIENCE] }));
		expect(taken.message).toBeUndefined();
		expect(taken.value?.isSceneReady).toBe(true);
		expect(taken.value?.sceneReports.map((sceneReport) => sceneReport.liveSessions.map(({ actorIndex }) => actorIndex))).toEqual(taken.value?.sceneReports.map(() => [0, AUDIENCE]));
		expect(taken.value?.sceneReports.at(-1)?.liveSessions[0]?.scene).toBeGreaterThan(view?.scene ?? 0);
		const after = outcomeNow(readRoomView({ session, actorIndex: 0 })).value;
		expect([...(view?.views ?? []), ...(taken.value?.sceneReports.flatMap((sceneReport) => sceneReport.liveSessions[0]?.views ?? []) ?? [])]).toEqual(after?.views);
	});

	it('says in words that an action for a scene that has passed is refused, writing nothing', () => {
		const artifact = outcomeNow(findRoom({ rooms, roomId })).value?.artifact ?? { appId: '', roomId: '', directory: '' };
		const session = outcomeNow(sessions.sessionOf(artifact)).value ?? missingSession();
		const recordBefore = Effect.runSync(session.service.readRecord());
		const refused = outcomeNow(sendRoomAction({ session, actorIndex: 0, scene: 1, action: take(1), listeners: [] }));
		expect(refused.message).toMatch(/^refused: this was sent for scene 1/u);
		expect(Effect.runSync(session.service.readRecord())).toEqual(recordBefore);
	});

	it('cuts the seeds of a new room from its root seeds, which its record says once its session is over, and draws the root seeds at random when it has none', async () => {
		const given = await openedRoom({ actors: AGENTS_ONLY, rootSeeds: rootSeedsFrom({ seed: 3, actorCount: 3 }) });
		expect(recordOf(given).at(-1)).toEqual(secretLineFrom({ seed: 3, actorCount: 3 }));
		const drawn = recordOf(await openedRoom({ actors: AGENTS_ONLY, rootSeeds: undefined })).at(-1);
		const seeds = drawn?.type === 'secret' ? drawn : undefined;
		expect([seeds?.sessionSeed, seeds?.orderSeed, ...(seeds?.actorSeeds ?? [])].map((seed) => seed?.length)).toEqual([4, 4, 4, 4, 4]);
	});

	it('says, in words, that root seeds that are not four for each seed of the session are refused, and opens no room', async () => {
		const roomsBefore = outcomeNow(listRooms(rooms)).value?.length;
		const refused = await openedRoom({ actors: AGENTS_ONLY, rootSeeds: [1, 2, 3] });
		expect(refused.message).toBe('refused: a session of 3 actors has 5 seeds of 4 numbers, so 20 root seeds, and 3 were given');
		expect(outcomeNow(listRooms(rooms)).value?.length).toBe(roomsBefore);
	});

	it('says, in words, that there is no room for a room id of none, and for what is not a room id', () => {
		expect(outcomeNow(findRoom({ rooms, roomId: '017f22e2-79b0-7cc3-98c4-dc0c0c07398f' })).message).toContain('there is no room 017f22e2-79b0-7cc3-98c4-dc0c0c07398f');
		expect(outcomeNow(findRoom({ rooms, roomId: '../../etc' })).message).toContain('is not a room id');
	});
});

/** What a test's room has in place of a session it could not open, which fails it. */
const missingSession = (): never => {
	throw new Error('the room has no session');
};

describe('roomsFolderOf', () => {
	it('keeps the rooms of the app id given in the artifact directory', () => {
		expect(roomsFolderOf({ artifactDirectory: '/home/a/artifacts', appId: 'some-app' })).toEqual({ artifactDirectory: '/home/a/artifacts', appId: 'some-app' });
	});

	it('refuses an app id that is not the name of a folder', () => {
		expect(() => roomsFolderOf({ artifactDirectory: '/a', appId: '../b' })).toThrow('"../b" is not an app id');
		expect(() => roomsFolderOf({ artifactDirectory: '/a', appId: '' })).toThrow('is not an app id');
	});
});

describe('isPersonOrAudience', () => {
	const actors = [{ type: 'person' }, { type: 'agent' }];

	it('is true for a person and for the audience', () => {
		expect([isPersonOrAudience({ actors, actorIndex: 0 }), isPersonOrAudience({ actors, actorIndex: AUDIENCE })]).toEqual([true, true]);
	});

	it("is false for an agent and for an index that is nobody's", () => {
		expect([isPersonOrAudience({ actors, actorIndex: 1 }), isPersonOrAudience({ actors, actorIndex: 2 })]).toEqual([false, false]);
	});
});

describe('asksForClock', () => {
	it('is whether a length or a countdown was sent, whatever it says', () => {
		expect([{ sessionSeconds: 10 }, { countdownSeconds: 'soon' }, { actors: [] }, null, 'sessionSeconds'].map(asksForClock)).toEqual([true, true, false, false, false]);
	});
});

describe('readNewRoomClock', () => {
	it('takes a length and a countdown of 5 to 60 seconds, each left out for the devkit to say', () => {
		expect(readNow(readNewRoomClock({ actors: [], sessionSeconds: 12, countdownSeconds: 5 })).value).toEqual({ sessionSeconds: 12, countdownSeconds: 5 });
		expect(readNow(readNewRoomClock({ countdownSeconds: 60 })).value).toEqual({ countdownSeconds: 60 });
		expect(readNow(readNewRoomClock({})).value).toEqual({});
	});

	it('refuses a countdown of 4 and of 61 seconds, and what is no whole number of seconds', () => {
		for (const countdownSeconds of [4, 61, 5.5, '10', null]) {
			expect(readNow(readNewRoomClock({ countdownSeconds })).message, String(countdownSeconds)).toBe('the countdown is a whole number of seconds from 5 to 60');
		}
		for (const sessionSeconds of [10.5, '10', null]) {
			expect(readNow(readNewRoomClock({ sessionSeconds })).message, String(sessionSeconds)).toBe("a session's length is a whole number of seconds");
		}
	});
});

describe('openAsyncRoom', () => {
	const lanesApp = writeLanes({ name: 'proxy-async' });
	afterAll(lanesApp.remove);
	const lanesRooms = roomsFolderOf({ artifactDirectory: lanesApp.artifactDirectory, appId: APP_ID });
	const newRoom: NewRoom = { actors: [{ type: 'person' }], rootSeeds: undefined };

	it("is for the app's longest session and a countdown of 5 seconds unless the clock says otherwise, with no tick performed", async () => {
		const startOf = async (clock: { readonly sessionSeconds?: number; readonly countdownSeconds?: number }) => {
			const { artifact, session } = await Effect.runPromise(openAsyncRoom({ rooms: lanesRooms, appDirectory: lanesApp.appDirectory, newRoom, clock }));
			const { start } = await Effect.runPromise(findRoom({ rooms: lanesRooms, roomId: artifact.roomId }));
			return [start.type === 'async' ? [start.sessionSeconds, start.countdownSeconds] : undefined, Effect.runSync(session.service.readStanding()).elapsedMilliseconds];
		};
		expect([await startOf({}), await startOf({ sessionSeconds: 11, countdownSeconds: 30 })]).toEqual([
			[[20, 5], 0],
			[[11, 30], 0],
		]);
	});
});
