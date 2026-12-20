/**
 * The sockets the proxy holds open, on a server of the test's own with one
 * route that responds through `respondToSocketRequest`, opened with Node's own
 * `WebSocket` as a page opens one.
 */
import { createServer, request as httpRequest } from 'node:http';
import * as NodeHttpServer from '@effect/platform-node/NodeHttpServer';
import type { LiveSession } from '@tomatonapp/session-service';
import { Effect, Exit, Scope } from 'effect';
import { HttpRouter, HttpServerRequest } from 'effect/http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OpenSessions } from '../open_sessions.ts';
import { CLOSED_AS_OVER, CLOSED_AS_UNREADABLE, isOverOf, RoomSockets, type SocketRequest } from '../room_sockets.ts';

/** A live session of actor `actorIndex`, with `views` (views by entry) and `changes`. */
const liveSessionOf = ({ actorIndex, views, ...changes }: { readonly actorIndex: number; readonly views: ReadonlyArray<ReadonlyArray<unknown>> } & Partial<Omit<LiveSession, 'actorIndex' | 'views'>>): LiveSession => ({
	actorIndex,
	views: views.map((shown, scene) => ({ scene, views: shown })),
	scene: 1,
	isActive: false,
	awaitedActors: [],
	...changes,
});

/** What a socket the test opened was told: each message, as JSON, and how it was closed, once it was. */
type Opened = { readonly socket: WebSocket; readonly messages: Array<Record<string, unknown>>; closed: { readonly code: number } | undefined };

let sockets: RoomSockets;
let origin: string;
/** Where the test's server is kept, and where it serves, which is closed first, as the devkit closes its own. */
let scopes: { readonly servers: Scope.Closeable; readonly serving: Scope.Closeable };
/** The whole session each socket is sent first, by actor index; none for a room that cannot be read. Read when the socket is taken. */
let wholeSessions: Map<number, LiveSession>;

/** The line the calls of room `r` stand in, as the proxy's open sessions keep it. */
const sessions = new OpenSessions();

/** A request read as the proxy reads one: refused with the status `?refuse=<status>` gives, or else the socket of `?actor=<n>` of room `r`. */
const readRequest = (request: { readonly url?: string | undefined }): SocketRequest => {
	const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
	const refusal = query.get('refuse');
	if (refusal !== null) {
		return { type: 'refused', status: Number(refusal), message: `refused with ${refusal}` };
	}
	const actorIndex = Number(query.get('actor'));
	return {
		type: 'taken',
		roomId: 'r',
		actorIndex,
		readWholeSession: Effect.sync(() => {
			const whole = wholeSessions.get(actorIndex);
			return whole === undefined ? { message: 'no such room' } : { value: whole };
		}),
		inRoomLine: (effect) => sessions.inLine({ roomId: 'r', effect }),
	};
};

/** The one route of the test's server: every request at / is a request for a socket, read with `readRequest`. */
const SOCKET_ROUTE = HttpRouter.add(
	'GET',
	'/',
	Effect.gen(function* () {
		const request = yield* HttpServerRequest.HttpServerRequest;
		return yield* sockets.respondToSocketRequest(readRequest(request));
	}),
);

beforeEach(async () => {
	wholeSessions = new Map();
	sockets = new RoomSockets();
	const servers = Effect.runSync(Scope.make());
	scopes = { servers, serving: Effect.runSync(Scope.fork(servers)) };
	const port = await Effect.runPromise(
		Effect.gen(function* () {
			const server = yield* NodeHttpServer.make(() => createServer(), { port: 0, host: 'localhost', gracefulShutdownTimeout: '200 millis' }).pipe(Scope.provide(scopes.servers));
			const httpEffect = yield* HttpRouter.toHttpEffect(SOCKET_ROUTE).pipe(Scope.provide(scopes.serving));
			yield* server.serve(httpEffect).pipe(Scope.provide(scopes.serving));
			return 'port' in server.address ? server.address.port : 0;
		}),
	);
	origin = `ws://localhost:${port}`;
});

/** Stops the test's server serving, as the devkit stops. */
const stopServing = (): Promise<void> => Effect.runPromise(Scope.close(scopes.serving, Exit.void));

afterEach(async () => {
	await stopServing();
	await Effect.runPromise(Scope.close(scopes.servers, Exit.void));
});

/** Opens a socket for `actorIndex`, and gives it once its first message arrived (or it closed). */
const open = (actorIndex: number): Promise<Opened> =>
	new Promise((resolveOpened) => {
		const opened: Opened = { socket: new WebSocket(`${origin}/?actor=${actorIndex}`), messages: [], closed: undefined };
		opened.socket.onmessage = (message) => {
			opened.messages.push(JSON.parse(String(message.data)) as Record<string, unknown>);
			resolveOpened(opened);
		};
		opened.socket.onclose = (closing) => {
			opened.closed = { code: closing.code };
			resolveOpened(opened);
		};
	});

/** Waits until `isDone` holds, a little at a time. */
const until = async (isDone: () => boolean): Promise<void> => {
	for (let tries = 0; tries < 200 && !isDone(); tries++) {
		await new Promise((resolveWait) => setTimeout(resolveWait, 5));
	}
};

describe('RoomSockets', () => {
	it('sends a socket the whole session as its first message, with its type, and holds it for its actor', async () => {
		wholeSessions.set(0, liveSessionOf({ actorIndex: 0, views: [['a'], ['b']] }));
		const opened = await open(0);
		expect(opened.messages).toEqual([{ type: 'liveSession', ...liveSessionOf({ actorIndex: 0, views: [['a'], ['b']] }) }]);
		expect([sockets.listenersOf('r'), sockets.countOf('r')]).toEqual([[0], 1]);
	});

	it('gives each actor a socket is open for once, in actor order', async () => {
		for (const actorIndex of [2, -1, 0]) {
			wholeSessions.set(actorIndex, liveSessionOf({ actorIndex, views: [['a']] }));
		}
		await Promise.all([open(2), open(-1), open(0), open(2)]);
		expect([sockets.listenersOf('r'), sockets.countOf('r'), sockets.listenersOf('another room')]).toEqual([[-1, 0, 2], 4, []]);
	});

	it('tells each socket its own actor\'s live session, and nothing to one whose actor has none', async () => {
		wholeSessions.set(0, liveSessionOf({ actorIndex: 0, views: [['a']] }));
		wholeSessions.set(1, liveSessionOf({ actorIndex: 1, views: [['a']] }));
		const [ann, bo] = await Promise.all([open(0), open(1)]);
		sockets.tell({ roomId: 'r', liveSessions: [liveSessionOf({ actorIndex: 0, views: [], scene: 2 })] });
		await until(() => ann.messages.length === 2);
		expect([ann.messages[1]?.scene, ann.messages[1]?.views, bo.messages.length]).toEqual([2, [], 1]);
	});

	it('closes a socket of a session that is over after its whole session, and holds it no longer', async () => {
		wholeSessions.set(0, liveSessionOf({ actorIndex: 0, views: [['a']], result: [1, 2] }));
		const opened = await open(0);
		await until(() => opened.closed !== undefined);
		expect([opened.messages.length, opened.closed, sockets.countOf('r')]).toEqual([1, { code: CLOSED_AS_OVER }, 0]);
	});

	it('closes every socket after the last message of a session that ends', async () => {
		wholeSessions.set(0, liveSessionOf({ actorIndex: 0, views: [['a']] }));
		const opened = await open(0);
		sockets.tell({ roomId: 'r', liveSessions: [liveSessionOf({ actorIndex: 0, views: [['z']], failed: { scene: 3 } })] });
		await until(() => opened.closed !== undefined);
		expect([opened.messages.map(({ failed }) => failed), opened.closed, sockets.countOf('r')]).toEqual([[undefined, { scene: 3 }], { code: CLOSED_AS_OVER }, 0]);
	});

	it('lets go of a socket the page closed', async () => {
		wholeSessions.set(0, liveSessionOf({ actorIndex: 0, views: [['a']] }));
		const opened = await open(0);
		opened.socket.close();
		await until(() => sockets.countOf('r') === 0);
		expect(sockets.listenersOf('r')).toEqual([]);
	});

	it('closes a socket at once, saying so, when the room cannot be read', async () => {
		const opened = await open(0);
		await until(() => opened.closed !== undefined);
		expect([opened.messages, opened.closed]).toEqual([[], { code: CLOSED_AS_UNREADABLE }]);
	});

	it('lets every socket go when the server stops serving, which closes it as going away', async () => {
		wholeSessions.set(0, liveSessionOf({ actorIndex: 0, views: [['a']] }));
		const opened = await open(0);
		await stopServing();
		await until(() => opened.closed !== undefined);
		expect([opened.closed, sockets.countOf('r')]).toEqual([{ code: 1001 }, 0]);
	});

	it('gives each socket every action its room takes exactly once, in its whole session or after it, however close to its taking the action comes', async () => {
		const views: Array<string> = [];
		/** An action the room takes, as the proxy has one taken: the room's session changes, then its sockets are told. */
		const takeAction = (): void => {
			const view = `v${views.length}`;
			views.push(view);
			wholeSessions.set(0, liveSessionOf({ actorIndex: 0, views: [[...views]] }));
			sockets.tell({ roomId: 'r', liveSessions: [liveSessionOf({ actorIndex: 0, views: [[view]] })] });
		};
		takeAction();
		const taking = setInterval(takeAction, 1);
		const opened = await Promise.all(Array.from({ length: 8 }, () => open(0)));
		await new Promise((resolveWait) => setTimeout(resolveWait, 30));
		clearInterval(taking);
		await new Promise((resolveWait) => setTimeout(resolveWait, 30));
		const viewsOf = (socket: Opened) => socket.messages.flatMap((message) => (message.views as ReadonlyArray<{ readonly views: ReadonlyArray<string> }>).flatMap((entry) => entry.views));
		expect(opened.map(viewsOf)).toEqual(opened.map(() => views));
	});

	it('responds to a request it refuses with the status and words it was read with, as plain text, and opens no socket', async () => {
		const response = await responseTo({ path: '/?refuse=403', asksForSocket: true });
		expect([response, sockets.countOf('r')]).toEqual([{ status: 403, type: 'text/plain; charset=utf-8', text: 'refused with 403' }, 0]);
	});

	it('responds with 426 to a request it takes that does not ask for a WebSocket, and opens no socket', async () => {
		wholeSessions.set(0, liveSessionOf({ actorIndex: 0, views: [['a']] }));
		const response = await responseTo({ path: '/?actor=0', asksForSocket: false });
		expect([response.status, sockets.countOf('r')]).toEqual([426, 0]);
	});
});

/** The test's server's response to a request at `path`, asked to be upgraded to a WebSocket or not, when it opens no socket: its status, its type and its text. */
const responseTo = ({ path, asksForSocket }: { readonly path: string; readonly asksForSocket: boolean }) =>
	new Promise<{ readonly status: number; readonly type: string | undefined; readonly text: string }>((resolveResponse, rejectResponse) => {
		const asked = httpRequest(`${origin.replace('ws', 'http')}${path}`, {
			headers: asksForSocket ? { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==' } : {},
		});
		asked.on('response', (response) => {
			let text = '';
			response.on('data', (chunk: Buffer) => {
				text += chunk.toString('utf8');
			});
			response.on('end', () => resolveResponse({ status: response.statusCode ?? 0, type: response.headers['content-type'], text }));
		});
		asked.on('upgrade', () => rejectResponse(new Error('a socket was opened')));
		asked.on('error', rejectResponse);
		asked.end();
	});

describe('isOverOf', () => {
	it('says a session is over once it has its result, or failed', () => {
		expect([isOverOf({}), isOverOf({ result: [1] }), isOverOf({ failed: { scene: 1 } })]).toEqual([false, true, true]);
	});
});
