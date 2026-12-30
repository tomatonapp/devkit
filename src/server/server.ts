/**
 * The devkit's server: the `/api/` addresses and the sandbox, each Effect's
 * HTTP server for Node, listening on this computer only. The `/api/`
 * addresses are on a free port that only the first port, the pages', is told
 * of and passes them on to; the sandbox is on a port of its own.
 *
 * The routes of each are listed in one place (`API_ROUTES`,
 * `SANDBOX_ROUTES`), and anything else gets 404. A route reads what it needs
 * of the request and writes a response that is worked out elsewhere. Until
 * the server is told the first port's origin (`startServing`) it responds
 * with 503, and what dies in a route gets 500 and is printed.
 */
import { createServer } from 'node:http';
import * as NodeHttpServer from '@effect/platform-node/NodeHttpServer';
import { ByteSize, Context, Effect, Exit, Option, Scope } from 'effect';
import { HttpIncomingMessage, HttpRouter, HttpServerRequest, type HttpServerResponse } from 'effect/http';
import type * as NetAddress from 'effect/net/NetAddress';
import type { TimeLimits } from '../session_in_database.ts';
import { ROOM_ACTIONS_ROUTE, ROOM_ROUTE, ROOM_SECONDS_ROUTE, ROOM_SOCKET_ROUTE, ROOM_VIEW_ROUTE, ROOMS_ROUTE } from '../shared/api_addresses.ts';
import { PICTURE_ROUTE, PICTURES_PATH } from '../shared/sandbox_addresses.ts';
import { readAppNow, roomListDataResponseOf, roomPageDataResponseOf } from './page_data.ts';
import { MAX_BODY_BYTES, NOT_JSON_RESPONSE, newRoomResponseOf, type ProxyServed, readRoomSocketRequest, saysItSendsJson, secondsResponseOf, sentActionResponseOf, viewResponseOf } from './proxy/api.ts';
import { AsyncRoomSockets } from './proxy/async_room_sockets.ts';
import { AsyncRooms } from './proxy/async_rooms.ts';
import { OpenSessions } from './proxy/open_sessions.ts';
import type { RoomsFolder } from './proxy/proxy.ts';
import { RoomSockets } from './proxy/room_sockets.ts';
import { type DevkitResponse, responseOf, textResponseOf } from './response.ts';
import { framePageResponseOf, pictureResponseOf } from './sandbox/sandbox.ts';
import { agentsOf } from './served_app.ts';

/** The servers as they run: the origins of the `/api/` addresses and of the sandbox, what has them serve the app once the first port's origin is known, and what stops them. */
export type RunningServers = {
	readonly apiOrigin: string;
	readonly sandboxOrigin: string;
	/** Has both servers serve the app, from now on, behind the first port at `siteOrigin`: until then they respond with 503. */
	readonly startServing: (siteOrigin: string) => void;
	/** Stops serving, telling every socket still open that the devkit goes away (1001), closes both servers, and stops the clocks of the async rooms. */
	readonly close: () => Promise<void>;
};

/** What is served, once the server is told the first port's origin. */
type Served = {
	readonly appDirectory: string;
	readonly rooms: RoomsFolder;
	readonly sessions: OpenSessions;
	readonly sockets: RoomSockets;
	readonly asyncRooms: AsyncRooms;
	readonly asyncSockets: AsyncRoomSockets;
	/** The first port's origin, the devkit's pages', which is the only one a room's socket is taken from. */
	readonly siteOrigin: string;
	readonly sandboxOrigin: string;
};

/** What the proxy's addresses are given of what is served. The agents' ids are read when a room is opened, and are none when the app cannot be read. */
const proxyServedOf = (served: Served): ProxyServed => ({
	rooms: served.rooms,
	sessions: served.sessions,
	sockets: served.sockets,
	asyncRooms: served.asyncRooms,
	siteOrigin: served.siteOrigin,
	appDirectory: served.appDirectory,
	agentIds: readAppNow(served.appDirectory).pipe(
		Effect.map((appNow) => agentsOf(appNow).map(({ id }) => id)),
		Effect.orElseSucceed(() => []),
	),
});

/** What a route is given of the devkit: what it serves, once serving has started. */
class ServedService extends Context.Service<ServedService, Served>()('@tomatonapp/devkit/ServedService') {}

/** The part of the route's address named `name` (`roomId`), as the router decoded it; '' when there is none. */
const addressPartOf = (name: string): Effect.Effect<string, never, HttpRouter.RouteContext> => Effect.map(HttpRouter.params, (params) => params[name] ?? '');

/** The query of `request`'s address. */
const queryOf = (request: HttpServerRequest.HttpServerRequest): URLSearchParams => new URL(request.url, 'http://localhost').searchParams;

/** The JSON `request` sends, read; undefined when it sends none that can be read, or more than `MAX_BODY_BYTES`. */
const readJsonBody = (request: HttpServerRequest.HttpServerRequest): Effect.Effect<unknown> =>
	request.json.pipe(Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(MAX_BODY_BYTES)), Effect.option, Effect.map(Option.getOrUndefined));

/** GET /api/rooms: the room list's data. */
const roomListDataRoute = Effect.service(ServedService).pipe(Effect.flatMap(roomListDataResponseOf), Effect.map(responseOf));

/** GET /api/rooms/<room id>: the room page's data. */
const roomPageDataRoute = Effect.gen(function* () {
	const served = yield* ServedService;
	return responseOf(yield* roomPageDataResponseOf({ served, roomId: yield* addressPartOf('roomId') }));
});

/** The response to an address no route names. */
const NOT_FOUND_RESPONSE: DevkitResponse = textResponseOf({ status: 404, text: 'Not found' });

/** GET /api/rooms/<room id>/view?actor=<n>: what that actor is shown and may do now. */
const roomViewRoute = Effect.gen(function* () {
	const served = yield* ServedService;
	const request = yield* HttpServerRequest.HttpServerRequest;
	return responseOf(yield* viewResponseOf({ served: proxyServedOf(served), roomId: yield* addressPartOf('roomId'), query: queryOf(request) }));
});

/** GET /api/rooms/<room id>/seconds?actor=<n>&from=<second>: what that actor was shown in the seconds of an async session that is over. */
const roomSecondsRoute = Effect.gen(function* () {
	const served = yield* ServedService;
	const request = yield* HttpServerRequest.HttpServerRequest;
	return responseOf(yield* secondsResponseOf({ served: proxyServedOf(served), roomId: yield* addressPartOf('roomId'), query: queryOf(request) }));
});

/** GET /api/rooms/<room id>/socket?actor=<n>: the room's socket for that actor, or why it is refused. */
const roomSocketRoute = Effect.gen(function* () {
	const served = yield* ServedService;
	const request = yield* HttpServerRequest.HttpServerRequest;
	const read = yield* readRoomSocketRequest({ served: proxyServedOf(served), origin: request.headers.origin, roomId: yield* addressPartOf('roomId'), query: queryOf(request) });
	return yield* read.type === 'takenAsync' ? served.asyncSockets.respondToSocketRequest(read) : served.sockets.respondToSocketRequest(read);
});

/** POST /api/rooms: opens a room, from the JSON the request sends. */
const newRoomRoute = Effect.gen(function* () {
	const request = yield* HttpServerRequest.HttpServerRequest;
	if (!saysItSendsJson(request.headers['content-type'])) {
		return responseOf(NOT_JSON_RESPONSE);
	}
	const served = yield* ServedService;
	return responseOf(yield* newRoomResponseOf({ served: proxyServedOf(served), body: yield* readJsonBody(request) }));
});

/** POST /api/rooms/<room id>/actions: a person's action, from the JSON the request sends. */
const sentActionRoute = Effect.gen(function* () {
	const request = yield* HttpServerRequest.HttpServerRequest;
	if (!saysItSendsJson(request.headers['content-type'])) {
		return responseOf(NOT_JSON_RESPONSE);
	}
	const served = yield* ServedService;
	return responseOf(yield* sentActionResponseOf({ served: proxyServedOf(served), roomId: yield* addressPartOf('roomId'), body: yield* readJsonBody(request) }));
});

/** GET / of the sandbox: the frame's page. */
const framePageRoute = Effect.service(ServedService).pipe(
	Effect.flatMap((served) => framePageResponseOf({ appDirectory: served.appDirectory, siteOrigin: served.siteOrigin })),
	Effect.map(responseOf),
);

/** GET /metadata/images/<name>.png of the sandbox: a picture of the app's description. */
const pictureRoute = Effect.gen(function* () {
	const served = yield* ServedService;
	const path = `${PICTURES_PATH.slice(1)}${yield* addressPartOf('file')}`;
	return responseOf(pictureResponseOf({ appDirectory: served.appDirectory, path }));
});

/** Anything no route names. */
const notFoundRoute = Effect.succeed(responseOf(NOT_FOUND_RESPONSE));

/** The routes of the `/api/` addresses, which the first port passes on: the pages' data and the proxy's addresses. */
const API_ROUTES = HttpRouter.addAll([
	HttpRouter.route('GET', ROOMS_ROUTE, roomListDataRoute),
	HttpRouter.route('GET', ROOM_ROUTE, roomPageDataRoute),
	HttpRouter.route('GET', ROOM_VIEW_ROUTE, roomViewRoute),
	HttpRouter.route('GET', ROOM_SECONDS_ROUTE, roomSecondsRoute),
	HttpRouter.route('GET', ROOM_SOCKET_ROUTE, roomSocketRoute),
	HttpRouter.route('POST', ROOMS_ROUTE, newRoomRoute),
	HttpRouter.route('POST', ROOM_ACTIONS_ROUTE, sentActionRoute),
	HttpRouter.route('*', '*', notFoundRoute),
]);

/** The routes of the sandbox's port: the frame's page, and the pictures of the app's description. */
const SANDBOX_ROUTES = HttpRouter.addAll([
	HttpRouter.route('GET', '/', framePageRoute),
	HttpRouter.route('GET', PICTURE_ROUTE, pictureRoute),
	HttpRouter.route('*', '*', notFoundRoute),
]);

/** The response to a request that comes before the server serves the app: the devkit is still starting. */
const STARTING_RESPONSE: DevkitResponse = { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '1' }, body: 'The devkit is starting.' };

/** The response to a request whose route died: what died is printed in the terminal. */
const SOMETHING_WENT_WRONG_RESPONSE: DevkitResponse = textResponseOf({ status: 500, text: 'Something went wrong; the devkit says what in its terminal.' });

/** The routes' HTTP effect, given what the devkit serves (`servedNow`): 503 until there is something, and 500 for a route that dies, which is printed. */
const httpEffectWhenServed = <E, R>({
	httpEffect,
	servedNow,
}: {
	readonly httpEffect: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>;
	readonly servedNow: () => Served | undefined;
}): Effect.Effect<HttpServerResponse.HttpServerResponse, E, Exclude<R, ServedService>> =>
	Effect.suspend(() => {
		const served = servedNow();
		return served === undefined ? Effect.succeed(responseOf(STARTING_RESPONSE)) : httpEffect.pipe(Effect.provideService(ServedService, served));
	}).pipe(
		Effect.catchDefect((defect) =>
			Effect.sync(() => {
				console.error(defect);
				return responseOf(SOMETHING_WENT_WRONG_RESPONSE);
			}),
		),
	);

/** How long the devkit, as it stops, waits for the pages to respond to the close of their sockets, before it drops them. */
const GRACE_WHEN_STOPPING = '500 millis';

/** Where the servers are kept (`servers`) and where they serve (`serving`), which is closed first: the server then tells each socket still open that it goes away, before it waits for its connections to close. */
type ServerScopes = { readonly servers: Scope.Scope; readonly serving: Scope.Scope };

/** The origin a server listens at, on this computer. */
const originOf = (address: NetAddress.SocketAddress): string => `http://localhost:${'port' in address ? address.port : 0}`;

/** Serves `routes` on `port` of this computer, given what the devkit serves (`servedNow`); gives the origin it listens at. Fails with Node's own error when the port cannot be had. */
const serveRoutesOn = ({
	port,
	routes,
	servedNow,
	scopes,
}: {
	readonly port: number;
	readonly routes: typeof API_ROUTES | typeof SANDBOX_ROUTES;
	readonly servedNow: () => Served | undefined;
	readonly scopes: ServerScopes;
}) =>
	Effect.gen(function* () {
		const server = yield* NodeHttpServer.make(() => createServer(), { port, host: 'localhost', gracefulShutdownTimeout: GRACE_WHEN_STOPPING }).pipe(
			Scope.provide(scopes.servers),
			Effect.catchTag('ServeError', ({ cause }) => Effect.fail(cause)),
		);
		const httpEffect = yield* HttpRouter.toHttpEffect(routes).pipe(Scope.provide(scopes.serving));
		yield* server.serve(httpEffectWhenServed({ httpEffect, servedNow })).pipe(Scope.provide(scopes.serving));
		return originOf(server.address);
	});

/** Stops serving, then closes the servers. */
const closeServers = (scopes: ServerScopes & { readonly servers: Scope.Closeable; readonly serving: Scope.Closeable }): Promise<void> =>
	Effect.runPromise(Effect.andThen(Scope.close(scopes.serving, Exit.void), Scope.close(scopes.servers, Exit.void)));

/** Listens with the `/api/` addresses on a free port of this computer, which only the first port is told of, and with the sandbox on `sandboxPort`; gives the origin of each. */
const listenWithApiAndSandbox = ({ sandboxPort, servedNow, scopes }: { readonly sandboxPort: number; readonly servedNow: () => Served | undefined; readonly scopes: ServerScopes }) =>
	Effect.gen(function* () {
		const apiOrigin = yield* serveRoutesOn({ port: 0, routes: API_ROUTES, servedNow, scopes });
		const sandboxOrigin = yield* serveRoutesOn({ port: sandboxPort, routes: SANDBOX_ROUTES, servedNow, scopes });
		return { apiOrigin, sandboxOrigin };
	});

/**
 * Starts the servers: listens with the `/api/` addresses, over the rooms of
 * `rooms`, each sync session held to `timeLimits`, and the app in
 * `appDirectory`, on a free port of this computer, and with the sandbox
 * on `sandboxPort` (0 for any free one). It responds with 503 until it is
 * told the first port's origin (`startServing`). Fails when a port cannot
 * be had, having stopped what it started.
 */
export const startServers = async ({
	appDirectory,
	rooms,
	sandboxPort,
	timeLimits,
}: {
	readonly appDirectory: string;
	readonly rooms: RoomsFolder;
	readonly sandboxPort: number;
	readonly timeLimits: TimeLimits;
}): Promise<RunningServers> => {
	const sockets = new RoomSockets();
	const sessions = new OpenSessions(timeLimits);
	const asyncSockets = new AsyncRoomSockets();
	const asyncRooms = new AsyncRooms({ sessions, sockets: asyncSockets });
	let served: Served | undefined;
	const servedNow = (): Served | undefined => served;
	const servers = Effect.runSync(Scope.make());
	const scopes = { servers, serving: Effect.runSync(Scope.fork(servers)) };
	const { apiOrigin, sandboxOrigin } = await Effect.runPromise(listenWithApiAndSandbox({ sandboxPort, servedNow, scopes })).catch(async (error: unknown) => {
		await closeServers(scopes);
		throw error;
	});
	const startServing = (siteOrigin: string): void => {
		served = { appDirectory, rooms, sessions, sockets, asyncRooms, asyncSockets, siteOrigin, sandboxOrigin };
	};
	const close = async (): Promise<void> => {
		// The servers first, so that no request opens a room, whose clock would start, after the clocks were stopped.
		await closeServers(scopes);
		await Effect.runPromise(asyncRooms.close());
	};
	return { apiOrigin, sandboxOrigin, startServing, close };
};
