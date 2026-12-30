/** A server of a test's own, with one route that responds to a request for a socket, and the sockets a test opens on it with Node's own `WebSocket`, as a page opens one. */
import { createServer } from 'node:http';
import * as NodeHttpServer from '@effect/platform-node/NodeHttpServer';
import { Effect, Exit, Scope } from 'effect';
import { HttpRouter, HttpServerRequest, type HttpServerResponse } from 'effect/http';

/** The server: the port it listens on, on this computer, and what stops it. */
export type SocketServer = {
	readonly port: number;
	/** Stops it, telling the sockets still open that it goes away. */
	readonly close: () => Promise<void>;
};

/** Starts a server whose every request at `/` is responded to with `respond`, given the query of its address. */
export const startSocketServer = async (
	respond: (query: URLSearchParams) => Effect.Effect<HttpServerResponse.HttpServerResponse, never, HttpServerRequest.HttpServerRequest>,
): Promise<SocketServer> => {
	const servers = Effect.runSync(Scope.make());
	const serving = Effect.runSync(Scope.fork(servers));
	const route = HttpRouter.add(
		'GET',
		'/',
		Effect.gen(function* () {
			const request = yield* HttpServerRequest.HttpServerRequest;
			return yield* respond(new URL(request.url, 'http://localhost').searchParams);
		}),
	);
	const port = await Effect.runPromise(
		Effect.gen(function* () {
			const server = yield* NodeHttpServer.make(() => createServer(), { port: 0, host: 'localhost', gracefulShutdownTimeout: '200 millis' }).pipe(Scope.provide(servers));
			yield* server.serve(yield* HttpRouter.toHttpEffect(route).pipe(Scope.provide(serving))).pipe(Scope.provide(serving));
			return 'port' in server.address ? server.address.port : 0;
		}),
	);
	return { port, close: () => Effect.runPromise(Effect.andThen(Scope.close(serving, Exit.void), Scope.close(servers, Exit.void))) };
};

/** A socket a test opened: each message it was sent, as JSON, and the code it was closed with, once it was. */
export type OpenedSocket = { readonly socket: WebSocket; readonly messages: Array<Record<string, unknown>>; closedWith: number | undefined };

/** Opens a socket at `address`, and gives it once its first message has arrived, or it closed. An `origin` is sent when it is given, as a browser sends the page's. */
export const openSocketAt = ({ address, origin }: { readonly address: string; readonly origin?: string }): Promise<OpenedSocket> =>
	new Promise((resolveOpened) => {
		// Node's `WebSocket` takes the headers of its request beside what a browser's does, which its types do not say.
		const options = (origin === undefined ? {} : { headers: { origin } }) as unknown as string[];
		const opened: OpenedSocket = { socket: new WebSocket(address, options), messages: [], closedWith: undefined };
		opened.socket.onmessage = (message) => {
			opened.messages.push(JSON.parse(String(message.data)));
			resolveOpened(opened);
		};
		opened.socket.onclose = ({ code }) => {
			opened.closedWith = code;
			resolveOpened(opened);
		};
	});

/** Waits until `isDone` holds, a little at a time, for five seconds at most. */
export const until = async (isDone: () => boolean): Promise<void> => {
	const startedAt = performance.now();
	while (!isDone() && performance.now() - startedAt < 5_000) {
		await new Promise((resolveWait) => setTimeout(resolveWait, 5));
	}
};
