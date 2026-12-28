/** The proxy's addresses, as the responses they give, with no server: a request for a room's socket read as taken or refused, the view, an action, and a room opened; and each held to the time limits of the open sessions. */
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rootSeedsOf, seedsOf } from '@tomatonapp/tomaton-v1';
import { letAnyoneSend, pickUp, take } from '@tomatonapp/tomaton-v1/test';
import { AUDIENCE } from '@tomatonapp/session-service';
import { Effect } from 'effect';
import { afterAll, describe, expect, it } from 'vitest';
import { schemaDirectoryOf } from '../../served_app.ts';
import { agentGoingRound, startGoingRound, takeGoingRound } from '../../../test/going_round.ts';
import { APP_ID, writePickUp } from '../../../test/test_app.ts';
import { newRoomResponseOf, readRoomSocketRequest, saysItSendsJson, sentActionResponseOf, viewResponseOf } from '../api.ts';
import { OpenSessions } from '../open_sessions.ts';
import { openRoom, roomsFolderOf } from '../proxy.ts';
import { RoomSockets } from '../room_sockets.ts';

const pickUpApp = writePickUp('api');
afterAll(pickUpApp.remove);
// Pick Up with everyone active at once, so that one person's action makes no scene ready, and two people send for one scene.
const everyoneActive = pickUp();
letAnyoneSend(everyoneActive);
writeFileSync(join(schemaDirectoryOf(pickUpApp.appDirectory), 'tomaton.json'), JSON.stringify(everyoneActive));
const rooms = roomsFolderOf({ artifactDirectory: pickUpApp.artifactDirectory, appId: APP_ID });
const SITE_ORIGIN = 'http://localhost:5181';
const served = { rooms, sessions: new OpenSessions(), siteOrigin: SITE_ORIGIN };

/** The room id of a room of two people and an agent between them. */
const roomId = await Effect.runPromise(
	openRoom({
		rooms,
		schemaDirectory: schemaDirectoryOf(pickUpApp.appDirectory),
		newRoom: { actors: [{ type: 'person' }, { type: 'agent', id: '0' }, { type: 'person' }], rootSeeds: rootSeedsOf(seedsOf({ seed: 1, actorCount: 3 })) },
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

	it('refuses an agent, an index the room does not have, and what is not an index with 400', () => {
		for (const actor of ['1', '3', '-2', 'Ann', '']) {
			expect(readFor({ actor }), actor).toEqual({ type: 'refused', status: 400, message: "actor is a person's index, or -1 for the audience" });
		}
	});
});

/** The response `effect` gives, worked out now. */
const responseNow = <A>(effect: Effect.Effect<A>): A => Effect.runSync(effect);

/** The response `effect` gives, once it is worked out: opening a room makes its tables, which is not synchronous. */
const responseLater = <A>(effect: Effect.Effect<A>): Promise<A> => Effect.runPromise(effect);

/** What the addresses that respond over HTTP are given: the rooms, with sockets none of which is open, and the app's agents. */
const proxyServed = { ...served, schemaDirectory: schemaDirectoryOf(pickUpApp.appDirectory), agentIds: Effect.succeed(['0', '1']), sockets: new RoomSockets() };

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

	it('is 400 with why for what is not a room to open', async () => {
		const response = await responseLater(newRoomResponseOf({ served: proxyServed, body: undefined }));
		expect([response.status, typeof (JSON.parse(response.body) as { readonly message: unknown }).message]).toEqual([400, 'string']);
	});
});

describe('the time limits of the open sessions', () => {
	/** Pick Up's app with `tomaton` as its tomaton and `agent` as its agent `0`, written for one test, its rooms held to half a second for a scene and for an agent's question. */
	const servedGoingRound = ({ name, tomaton, agent }: { readonly name: string; readonly tomaton?: unknown; readonly agent?: unknown }) => {
		const written = writePickUp(name);
		const schemaDirectory = schemaDirectoryOf(written.appDirectory);
		if (tomaton !== undefined) {
			writeFileSync(join(schemaDirectory, 'tomaton.json'), JSON.stringify(tomaton));
		}
		if (agent !== undefined) {
			writeFileSync(join(schemaDirectory, 'agents', '0.json'), JSON.stringify(agent));
		}
		afterAll(written.remove);
		return {
			written,
			served: {
				rooms: roomsFolderOf({ artifactDirectory: written.artifactDirectory, appId: APP_ID }),
				sessions: new OpenSessions({ millisecondsForScene: 500, millisecondsForAgentQuestion: 500 }),
				siteOrigin: SITE_ORIGIN,
				schemaDirectory,
				agentIds: Effect.succeed(['0', '1']),
				sockets: new RoomSockets(),
			},
		};
	};
	const AMONG_AGENTS = { actors: [{ type: 'agent', id: '0' }, { type: 'agent', id: '1' }, { type: 'agent', id: '1' }] };

	it('refuse a room whose start goes round once it has taken the time of a scene, with why, and keep no room', async () => {
		const { written, served: goingRound } = servedGoingRound({ name: 'api-start', tomaton: startGoingRound() });
		const response = await responseLater(newRoomResponseOf({ served: goingRound, body: AMONG_AGENTS }));
		expect([response.status, JSON.parse(response.body), readdirSync(written.roomsDirectory)]).toEqual([400, { message: 'the start of the session took more than 0.5 seconds' }, []]);
	});

	it('end a session whose scene goes round in failure once it has taken its time, which the room opened says', async () => {
		const { served: goingRound } = servedGoingRound({ name: 'api-scene', tomaton: takeGoingRound() });
		const response = await responseLater(newRoomResponseOf({ served: goingRound, body: AMONG_AGENTS }));
		expect([response.status, (JSON.parse(response.body) as { readonly message?: string }).message]).toEqual([201, 'the tomaton failed: the scene took more than 0.5 seconds']);
	});

	it("end a session in failure once an agent's question that goes round has taken its time, which the action that let it be asked gets in response", async () => {
		const { served: goingRound } = servedGoingRound({ name: 'api-agent', agent: agentGoingRound() });
		const opened = await responseLater(newRoomResponseOf({ served: goingRound, body: { actors: [{ type: 'person' }, { type: 'agent', id: '0' }, { type: 'agent', id: '1' }] } }));
		const { roomId: goingRoundRoom } = JSON.parse(opened.body) as { readonly roomId: string };
		// The person's take makes the first scene ready, after which the agent of actor 1 is asked for its own.
		const taken = await responseLater(sentActionResponseOf({ served: goingRound, roomId: goingRoundRoom, body: { actorIndex: 0, scene: 1, action: take(1) } }));
		expect([taken.status, JSON.parse(taken.body)]).toEqual([409, { message: 'the agent of actor 1 failed: the agent did not choose its action within 0.5 seconds' }]);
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
