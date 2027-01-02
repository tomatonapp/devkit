/** The proxy's addresses, as the responses they give, with no server: a request for a room's socket read as taken or refused, the view, the seconds of an async session, an action, and a room opened; and each held to the time limits of the open sessions. */
import { existsSync, readdirSync } from 'node:fs';
import { allAtOnce, take, type TestApp, wholeAppOf } from '@tomatonapp/tomaton-app/test';
import { AUDIENCE, REVEALED } from '@tomatonapp/session-service';
import { Effect } from 'effect';
import { afterAll, describe, expect, it } from 'vitest';
import type { AsyncArtifactStart } from '../../../artifacts/artifacts.ts';
import { proceedAsyncSession } from '../../../async_session_in_database.ts';
import type { RoomSecondsResponse } from '../../../shared/api_shapes.ts';
import { writeLanes } from '../../../test/async_apps.ts';
import { agentPastTheLimit, everyoneActive } from '../../../test/changed_apps.ts';
import { agentGoingRound, startGoingRound, takeGoingRound } from '../../../test/going_round.ts';
import { rootSeedsFrom } from '../../../test/root_seeds.ts';
import { APP_ID, writeWholeApp } from '../../../test/test_app.ts';
import { newRoomResponseOf, readRoomSocketRequest, saysItSendsJson, secondsResponseOf, sentActionResponseOf, viewResponseOf } from '../api.ts';
import { AsyncRoomSockets } from '../async_room_sockets.ts';
import { AsyncRooms } from '../async_rooms.ts';
import { OpenSessions } from '../open_sessions.ts';
import { findRoom, openRoom, roomsFolderOf } from '../proxy.ts';
import { RoomSockets } from '../room_sockets.ts';

// Pick Up with everyone active at once, so that one person's action makes no scene ready, and two people send for one scene.
const pickUpApp = writeWholeApp({ name: 'api', files: wholeAppOf(everyoneActive()) });
afterAll(pickUpApp.remove);
const rooms = roomsFolderOf({ artifactDirectory: pickUpApp.artifactDirectory, appId: APP_ID });
const SITE_ORIGIN = 'http://localhost:5181';
const sessions = new OpenSessions();
const served = { rooms, sessions, asyncRooms: new AsyncRooms({ sessions, sockets: new AsyncRoomSockets() }), siteOrigin: SITE_ORIGIN };

/** The room id of a room of two people and an agent between them. */
const roomId = await Effect.runPromise(
	openRoom({
		rooms,
		appDirectory: pickUpApp.appDirectory,
		newRoom: { actors: [{ type: 'person' }, { type: 'agent', id: '0' }, { type: 'person' }], rootSeeds: rootSeedsFrom({ seed: 1, actorCount: 3 }) },
	}),
).then(({ artifact }) => artifact.roomId);

/** The request for the socket of `actor`, from `origin` (the devkit's own pages unless given), read. */
const readFor = ({ actor, origin = SITE_ORIGIN, room = roomId }: { readonly actor: string; readonly origin?: string; readonly room?: string }) =>
	Effect.runSync(readRoomSocketRequest({ served, origin, roomId: room, query: new URLSearchParams({ actor }) }));

describe('readRoomSocketRequest', () => {
	it("takes a person's socket, and one of the audience, with how their whole session is read", () => {
		for (const actorIndex of [0, 2, AUDIENCE]) {
			const read = readFor({ actor: String(actorIndex) });
			expect([read.type, read.type === 'taken' ? [read.roomId, read.actorIndex, Effect.runSync(read.readWholeSession).value?.actorIndex] : undefined]).toEqual(['taken', [roomId, actorIndex, actorIndex]]);
		}
	});

	it('refuses a request from another origin than the devkit\'s own pages with 403', () => {
		expect(readFor({ actor: '0', origin: 'http://elsewhere.test' })).toEqual({ type: 'refused', status: 403, message: "a room's socket is opened only by the devkit's own pages" });
	});

	it('refuses a room that is not there with 404', () => {
		const read = readFor({ actor: '0', room: '017f22e2-79b0-7cc3-98c4-dc0c0c07398f' });
		expect([read.type, read.type === 'refused' ? read.status : undefined]).toEqual(['refused', 404]);
	});

	it('refuses an agent while the session goes on, an index the room does not have, and what is not an index with 400', () => {
		for (const actor of ['1', '3', '-3', 'Ann', '']) {
			expect(readFor({ actor }), actor).toEqual({ type: 'refused', status: 400, message: "actor is a person's index, an agent's once the session is over, -1 for the audience, or -2 for the revealed views" });
		}
	});

	it("takes an agent's socket once the session is over, with its whole session, and still refuses an index the room does not have", async () => {
		const opened = await Effect.runPromise(
			openRoom({ rooms, appDirectory: pickUpApp.appDirectory, newRoom: { actors: [{ type: 'agent', id: '0' }, { type: 'agent', id: '0' }], rootSeeds: rootSeedsFrom({ seed: 1, actorCount: 2 }) } }),
		);
		const read = readFor({ actor: '1', room: opened.artifact.roomId });
		const whole = read.type === 'taken' ? Effect.runSync(read.readWholeSession).value : undefined;
		expect([read.type, whole?.actorIndex, whole?.result !== undefined, whole?.isActive]).toEqual(['taken', 1, true, false]);
		expect(readFor({ actor: '2', room: opened.artifact.roomId })).toMatchObject({ type: 'refused', status: 400 });
	});

	it('refuses the revealed views while the session goes on, with 400 and why', () => {
		expect(readFor({ actor: '-2' })).toEqual({ type: 'refused', status: 400, message: 'refused: the revealed views are shown only once the session is over' });
	});
});

/** The response `effect` gives, worked out now. */
const responseNow = <A>(effect: Effect.Effect<A>): A => Effect.runSync(effect);

/** The response `effect` gives, once it is worked out: opening a room makes its tables, which is not synchronous. */
const responseLater = <A>(effect: Effect.Effect<A>): Promise<A> => Effect.runPromise(effect);

/** What the addresses that respond over HTTP are given: the rooms, with sockets none of which is open, and the app's agents. */
const proxyServed = { ...served, appDirectory: pickUpApp.appDirectory, agentIds: Effect.succeed(['0', '1']), sockets: new RoomSockets() };

describe('saysItSendsJson', () => {
	it('is whether the Content-Type is JSON, whatever its case and parameters', () => {
		expect(['application/json', 'Application/JSON; charset=utf-8', 'text/plain', undefined].map(saysItSendsJson)).toEqual([true, true, false, false]);
	});
});

describe('viewResponseOf', () => {
	it("is an actor's live session as JSON", () => {
		const response = responseNow(viewResponseOf({ served: proxyServed, roomId, query: new URLSearchParams({ actor: '0' }) }));
		expect([response.status, (JSON.parse(response.body) as { readonly actorIndex: number }).actorIndex]).toEqual([200, 0]);
	});

	it('is 400 with why for the revealed views while the session goes on', () => {
		const refused = responseNow(viewResponseOf({ served: proxyServed, roomId, query: new URLSearchParams({ actor: '-2' }) }));
		expect([refused.status, JSON.parse(refused.body)]).toEqual([400, { message: 'refused: the revealed views are shown only once the session is over' }]);
	});

	it('is 404 for no such room, and 400 for what is not an index', () => {
		expect(responseNow(viewResponseOf({ served: proxyServed, roomId: 'not-a-room', query: new URLSearchParams({ actor: '0' }) })).status).toBe(404);
		expect(responseNow(viewResponseOf({ served: proxyServed, roomId, query: new URLSearchParams({ actor: 'Ann' }) })).status).toBe(400);
	});
});

describe('sentActionResponseOf', () => {
	it('is 400 with why for an action that is not taken, and for what is not an action', () => {
		const refused = responseNow(sentActionResponseOf({ served: proxyServed, roomId, body: { actorIndex: 0, scene: 4, action: take(1) } }));
		expect([refused.status, JSON.parse(refused.body)]).toEqual([400, { message: 'refused: this was sent for scene 4, and the session is at scene 1 now' }]);
		expect(responseNow(sentActionResponseOf({ served: proxyServed, roomId, body: undefined })).status).toBe(400);
	});

	it('is 400, saying where and why in words, for an action of the wrong type, which changes nothing', () => {
		const refused = responseNow(sentActionResponseOf({ served: proxyServed, roomId, body: { actorIndex: 0, scene: 1, action: { count: 'one' } } }));
		expect([refused.status, JSON.parse(refused.body)]).toEqual([400, { message: expect.stringMatching(/^refused: [^]*count/u) }]);
		expect('submittedAction' in JSON.parse(responseNow(viewResponseOf({ served: proxyServed, roomId, query: new URLSearchParams({ actor: '0' }) })).body)).toBe(false);
	});

	it('is 404 for no such room', () => {
		expect(responseNow(sentActionResponseOf({ served: proxyServed, roomId: 'not-a-room', body: { actorIndex: 0, scene: 1, action: take(1) } })).status).toBe(404);
	});

	it("is 204 for an action taken, telling the room's sockets where the session stands even when no scene was performed", () => {
		const taken = responseNow(sentActionResponseOf({ served: proxyServed, roomId, body: { actorIndex: 0, scene: 1, action: take(1) } }));
		expect([taken.status, taken.body]).toEqual([204, '']);
		const view = JSON.parse(responseNow(viewResponseOf({ served: proxyServed, roomId, query: new URLSearchParams({ actor: '0' }) })).body) as { readonly scene: number; readonly submittedAction?: unknown; readonly awaitedActors: ReadonlyArray<number> };
		expect([view.scene, view.submittedAction, view.awaitedActors]).toEqual([1, take(1), [2]]);
	});
});

describe('newRoomResponseOf', () => {
	it('opens a room, gives its room id, and keeps its session open for the addresses that read it', async () => {
		const response = await responseLater(newRoomResponseOf({ served: proxyServed, body: { actors: [{ type: 'person' }, { type: 'agent', id: '0' }, { type: 'agent', id: '1' }] } }));
		const { roomId: opened } = JSON.parse(response.body) as { readonly roomId: string };
		expect([response.status, typeof opened]).toEqual([201, 'string']);
		expect(responseNow(viewResponseOf({ served: proxyServed, roomId: opened, query: new URLSearchParams({ actor: '0' }) })).status).toBe(200);
	});

	it('opens a room with the config sent for the app and for each agent actor, and refuses one that does not fit with 400 and why, keeping no room', async () => {
		const chosenApp = writeWholeApp({ name: 'api-config', files: wholeAppOf(allAtOnce()) });
		const chosenRooms = roomsFolderOf({ artifactDirectory: chosenApp.artifactDirectory, appId: APP_ID });
		const servedChosen = { ...proxyServed, appDirectory: chosenApp.appDirectory, rooms: chosenRooms, agentIds: Effect.succeed(['0']) };
		const config = { sceneCount: 1, startingScore: 'own-index', isAnyNumberAdded: false };
		const actors = [1, 2].map((greatestNumber) => ({ type: 'agent', id: '0', config: { greatestNumber } }));
		const refused = await responseLater(newRoomResponseOf({ served: servedChosen, body: { actors, config: { ...config, sceneCount: 'one' } } }));
		expect([refused.status, JSON.parse(refused.body).message, existsSync(chosenApp.roomsDirectory)]).toEqual([400, expect.stringMatching(/^refused: the config of the app does not fit: sceneCount: /u), false]);
		const opened = await responseLater(newRoomResponseOf({ served: servedChosen, body: { actors, config } }));
		const { start } = responseNow(findRoom({ rooms: chosenRooms, roomId: JSON.parse(opened.body).roomId }).pipe(Effect.orDie));
		chosenApp.remove();
		expect([opened.status, start.config, start.actors]).toEqual([201, config, actors]);
	});

	it('is 400 with why for more actors than the app takes, and keeps no room', async () => {
		const roomsBefore = readdirSync(pickUpApp.roomsDirectory);
		const refused = await responseLater(newRoomResponseOf({ served: proxyServed, body: { actors: Array.from({ length: 5 }, () => ({ type: 'person' })) } }));
		expect([refused.status, JSON.parse(refused.body), readdirSync(pickUpApp.roomsDirectory)]).toEqual([400, { message: 'refused: this app takes 2 to 4 actors, not 5' }, roomsBefore]);
	});

	it('is 400 with why for what is not a room to open', async () => {
		const response = await responseLater(newRoomResponseOf({ served: proxyServed, body: undefined }));
		expect([response.status, typeof (JSON.parse(response.body) as { readonly message: unknown }).message]).toEqual([400, 'string']);
	});
});

describe('the time limits of the open sessions', () => {
	/** The app `app`, written for one test, its rooms held to half a second for a scene and for an agent's question. */
	const servedGoingRound = ({ name, app }: { readonly name: string; readonly app: TestApp }) => {
		const written = writeWholeApp({ name, files: wholeAppOf(app) });
		afterAll(written.remove);
		const sessionsGoingRound = new OpenSessions({ millisecondsForScene: 500, millisecondsForAgentQuestion: 500 });
		return {
			written,
			served: {
				rooms: roomsFolderOf({ artifactDirectory: written.artifactDirectory, appId: APP_ID }),
				sessions: sessionsGoingRound,
				asyncRooms: new AsyncRooms({ sessions: sessionsGoingRound, sockets: new AsyncRoomSockets() }),
				siteOrigin: SITE_ORIGIN,
				appDirectory: written.appDirectory,
				agentIds: Effect.succeed(['0', '1']),
				sockets: new RoomSockets(),
			},
		};
	};
	const AMONG_AGENTS = { actors: [{ type: 'agent', id: '0' }, { type: 'agent', id: '0' }] };

	it('refuse a room whose start goes round once it has taken the time of a scene, with why, and keep no room', async () => {
		const { written, served: goingRound } = servedGoingRound({ name: 'api-start', app: startGoingRound() });
		const response = await responseLater(newRoomResponseOf({ served: goingRound, body: AMONG_AGENTS }));
		expect([response.status, JSON.parse(response.body), readdirSync(written.roomsDirectory)]).toEqual([400, { message: 'the start of the session took more than 0.5 seconds' }, []]);
	});

	it('end a session whose scene goes round in failure once it has taken its time, which the room opened says', async () => {
		const { served: goingRound } = servedGoingRound({ name: 'api-scene', app: takeGoingRound() });
		const response = await responseLater(newRoomResponseOf({ served: goingRound, body: AMONG_AGENTS }));
		expect([response.status, (JSON.parse(response.body) as { readonly message?: string }).message]).toEqual([201, 'the tomaton failed: the scene took more than 0.5 seconds']);
	});

	it("end a session in failure once an agent's question that goes round has taken its time, which the action that let it be asked gets in response", async () => {
		const { served: goingRound } = servedGoingRound({ name: 'api-agent', app: agentGoingRound() });
		const opened = await responseLater(newRoomResponseOf({ served: goingRound, body: { actors: [{ type: 'person' }, { type: 'agent', id: '0' }, { type: 'agent', id: '1' }] } }));
		const { roomId: goingRoundRoom } = JSON.parse(opened.body) as { readonly roomId: string };
		// The person's take makes the first scene ready, after which the agent of actor 1 is asked for its own.
		const taken = await responseLater(sentActionResponseOf({ served: goingRound, roomId: goingRoundRoom, body: { actorIndex: 0, scene: 1, action: take(1) } }));
		expect([taken.status, JSON.parse(taken.body)]).toEqual([409, { message: 'the agent of actor 1 failed: the agent did not choose its action within 0.5 seconds' }]);
	});

	it('are not waited for by an agent whose action is past a limit of `Action`: the session ends at once, as its failure', async () => {
		const { served: pastTheLimit } = servedGoingRound({ name: 'api-past-the-limit', app: agentPastTheLimit() });
		const response = await responseLater(newRoomResponseOf({ served: pastTheLimit, body: { actors: [{ type: 'agent', id: '1' }, { type: 'person' }] } }));
		expect([response.status, JSON.parse(response.body)]).toEqual([201, { roomId: expect.any(String), message: expect.stringMatching(/^the agent of actor 0 failed at extractors\.action: /u) }]);
	});
});

describe("a room's calls", () => {
	it('are taken one after the other when two actions are sent to a room at once', async () => {
		const opened = await responseLater(newRoomResponseOf({ served: proxyServed, body: { actors: [{ type: 'person' }, { type: 'agent', id: '0' }, { type: 'person' }] } }));
		const { roomId: both } = JSON.parse(opened.body) as { readonly roomId: string };
		const responses = await responseLater(
			Effect.all(
				[0, 2].map((actorIndex) => sentActionResponseOf({ served: proxyServed, roomId: both, body: { actorIndex, scene: 1, action: take(1) } })),
				{ concurrency: 'unbounded' },
			),
		);
		const view = JSON.parse(responseNow(viewResponseOf({ served: proxyServed, roomId: both, query: new URLSearchParams({ actor: '0' }) })).body) as { readonly scene: number };
		expect([responses.map(({ status }) => status), view.scene]).toEqual([[204, 204], 2]);
	});
});

describe('an async app', () => {
	const lanesApp = writeLanes({ name: 'api-async' });
	const lanesSessions = new OpenSessions();
	const asyncRooms = new AsyncRooms({ sessions: lanesSessions, sockets: new AsyncRoomSockets() });
	afterAll(async () => {
		await Effect.runPromise(asyncRooms.close());
		lanesApp.remove();
	});
	const servedLanes = {
		...proxyServed,
		appDirectory: lanesApp.appDirectory,
		rooms: roomsFolderOf({ artifactDirectory: lanesApp.artifactDirectory, appId: APP_ID }),
		sessions: lanesSessions,
		asyncRooms,
	};
	const ACTORS = [{ type: 'person' }, { type: 'agent', id: '0' }];

	/** The status and the JSON of the response to a new room asked for with `clock`. */
	const openWith = async (clock: Readonly<Record<string, unknown>>) => {
		const { status, body } = await responseLater(newRoomResponseOf({ served: servedLanes, body: { actors: ACTORS, ...clock } }));
		return { status, body: JSON.parse(body) as { readonly roomId: string; readonly message?: string } };
	};
	const viewFor = ({ roomId: room, actor }: { readonly roomId: string; readonly actor: string }) => {
		const { status, body } = responseNow(viewResponseOf({ served: servedLanes, roomId: room, query: new URLSearchParams({ actor }) }));
		return { status, body: JSON.parse(body) as Record<string, unknown> };
	};

	it("opens a room for the app's longest session unless a length is asked for, whose view is its time, its length and what the viewer is shown", async () => {
		const [longest, asked] = [await openWith({}), await openWith({ sessionSeconds: 10, countdownSeconds: 60 })];
		expect([longest.status, asked.status]).toEqual([201, 201]);
		expect(viewFor({ roomId: longest.body.roomId, actor: '0' })).toMatchObject({ status: 200, body: { elapsedMilliseconds: 0, sessionMilliseconds: 20_000, view: { place: 0 } } });
		expect(viewFor({ roomId: asked.body.roomId, actor: '-1' }).body).toMatchObject({ sessionMilliseconds: 10_000 });
		expect(viewFor({ roomId: asked.body.roomId, actor: '-2' })).toEqual({ status: 400, body: { message: 'refused: the revealed view is shown only once the session is over' } });
	});

	it("refuses a length below the app's shortest and above its longest, and a countdown of 4 and of 61 seconds, and keeps no room", async () => {
		const roomsBefore = readdirSync(lanesApp.roomsDirectory);
		for (const sessionSeconds of [9, 21]) {
			expect(await openWith({ sessionSeconds })).toEqual({ status: 400, body: { message: expect.stringMatching(new RegExp(`10 to 20.*${sessionSeconds}`, 'u')) } });
		}
		for (const countdownSeconds of [4, 61]) {
			expect(await openWith({ countdownSeconds })).toEqual({ status: 400, body: { message: 'the countdown is a whole number of seconds from 5 to 60' } });
		}
		expect(readdirSync(lanesApp.roomsDirectory)).toEqual(roomsBefore);
	});

	it('is the only one a length or a countdown is taken for: a sync app refuses either', async () => {
		for (const clock of [{ sessionSeconds: 10 }, { countdownSeconds: 5 }]) {
			const refused = await responseLater(newRoomResponseOf({ served: proxyServed, body: { actors: [{ type: 'person' }, { type: 'person' }], ...clock } }));
			expect([refused.status, JSON.parse(refused.body)]).toEqual([400, { message: expect.stringContaining('sync') }]);
		}
	});

	it('takes no action at the address of its actions, whatever was sent there', async () => {
		const { roomId: room } = (await openWith({})).body;
		for (const body of [{ action: { step: 1 } }, { actorIndex: 0, scene: 1, action: { step: 1 } }, undefined]) {
			const refused = responseNow(sentActionResponseOf({ served: servedLanes, roomId: room, body }));
			expect([refused.status, JSON.parse(refused.body)]).toEqual([409, { message: 'an async room takes its actions over its socket, not at this address' }]);
		}
	});

	/** The status and the JSON of the seconds of `room` asked for with `query`. */
	const secondsFor = ({ roomId: room, query }: { readonly roomId: string; readonly query: Readonly<Record<string, string>> }) => {
		const { status, body } = responseNow(secondsResponseOf({ served: servedLanes, roomId: room, query: new URLSearchParams(query) }));
		return { status, body: JSON.parse(body) as RoomSecondsResponse & { readonly message?: string } };
	};

	/** Proceeds the session of `room` to its end, with no clock. */
	const proceedToEnd = async (room: string) => {
		const { artifact, start } = await responseLater(findRoom({ rooms: servedLanes.rooms, roomId: room }).pipe(Effect.orDie));
		const { session } = await responseLater(asyncRooms.roomOf({ artifact, start: start as AsyncArtifactStart }).pipe(Effect.orDie));
		await responseLater(proceedAsyncSession(session).pipe(Effect.orDie));
	};

	it('gives the seconds of a session that is over, ten at once from the one asked for, fewer at the end and none past it, to every viewer, and refuses them while it goes on', async () => {
		const { roomId: room } = (await openWith({ sessionSeconds: 12 })).body;
		expect(secondsFor({ roomId: room, query: { actor: '0' } })).toEqual({ status: 409, body: { message: 'the session is not over' } });
		await proceedToEnd(room);

		const numbersOf = (query: Readonly<Record<string, string>>) => secondsFor({ roomId: room, query }).body.seconds.map(({ second }) => second);
		expect(numbersOf({ actor: '1' })).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
		expect([numbersOf({ actor: '1', from: '10' }), numbersOf({ actor: '1', from: '13' })]).toEqual([[10, 11, 12], []]);
		expect(secondsFor({ roomId: room, query: { actor: '0', from: '1' } }).body.seconds[0]?.lines[0]).toEqual({ elapsedMilliseconds: 1020, view: { place: 0, drawn: -1 } });
		const [revealed] = secondsFor({ roomId: room, query: { actor: '-2' } }).body.seconds;
		expect((revealed?.lines[0]?.view as { readonly drawn: number }).drawn).toBeGreaterThanOrEqual(0);
		for (const query of [{ actor: '2' }, { actor: 'Ann' }, {}, { actor: '0', from: '-1' }, { actor: '0', from: '1.5' }, { actor: '0', from: '' }] as ReadonlyArray<Readonly<Record<string, string>>>) {
			expect(secondsFor({ roomId: room, query }).status).toBe(400);
		}
	});

	it('is the only one whose seconds are given: a sync room gets 400, and no room 404', () => {
		expect(responseNow(secondsResponseOf({ served: proxyServed, roomId, query: new URLSearchParams({ actor: '0' }) }))).toMatchObject({ status: 400, body: JSON.stringify({ message: 'the session of a sync room is not kept in seconds' }) });
		expect(secondsFor({ roomId: 'not-a-room', query: { actor: '0' } }).status).toBe(404);
	});

	it('has its socket taken for each actor and the audience, and for the revealed view once the session is over alone, and refused for an index that is nobody\'s and from another origin', async () => {
		const { roomId: room } = (await openWith({})).body;
		const readSocket = ({ actor, origin = SITE_ORIGIN }: { readonly actor: string; readonly origin?: string }) => {
			const read = Effect.runSync(readRoomSocketRequest({ served: servedLanes, origin, roomId: room, query: new URLSearchParams({ actor }) }));
			return read.type === 'refused' ? read.status : [read.type, read.actorIndex];
		};
		expect(['0', '1', '-1'].map((actor) => readSocket({ actor }))).toEqual([0, 1, AUDIENCE].map((actorIndex) => ['takenAsync', actorIndex]));
		expect(['-2', '2', 'Ann', ''].map((actor) => readSocket({ actor }))).toEqual([400, 400, 400, 400]);
		expect(readSocket({ actor: '0', origin: 'http://elsewhere.test' })).toBe(403);
		await proceedToEnd(room);
		expect(readSocket({ actor: '-2' })).toEqual(['takenAsync', REVEALED]);
	});
});
