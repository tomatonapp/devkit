/** A request for a room's socket, whichever type the room is of: refused in words, or upgraded to a WebSocket and served. */
import { Effect, Option } from 'effect';
import { HttpServerRequest, HttpServerResponse } from 'effect/http';
import type * as Socket from 'effect/socket/Socket';
import { responseOf, textResponseOf } from '../response.ts';

/** The code a socket is closed with once its session is over: it was closed as it should be. */
export const CLOSED_AS_OVER = 1000;
/** The code a socket is closed with when the room cannot be read: something went wrong on the server. */
export const CLOSED_AS_UNREADABLE = 1011;

/** A request for a socket that is refused, with the status it gets, and why. */
export type RefusedSocketRequest = { readonly type: 'refused'; readonly status: number; readonly message: string };

/** The status a request for a socket gets when it does not ask to be upgraded to a WebSocket. */
const UPGRADE_REQUIRED = 426;

/** Whether `request` was refused. */
const isRefused = <Taken extends { readonly type: string }>(request: Taken | RefusedSocketRequest): request is RefusedSocketRequest => request.type === 'refused';

/** Responds to a request for a socket, read (`request`): refused, with its status and words as plain text, and no socket opens; or taken, upgraded to a WebSocket and served with `serve` until it closes. A request that does not ask to be upgraded gets 426. */
export const respondWithSocket = <Taken extends { readonly type: string }>({
	request,
	serve,
}: {
	readonly request: Taken | RefusedSocketRequest;
	readonly serve: (taken: { readonly socket: Socket.Socket; readonly request: Taken }) => Effect.Effect<void>;
}): Effect.Effect<HttpServerResponse.HttpServerResponse, never, HttpServerRequest.HttpServerRequest> =>
	Effect.gen(function* () {
		if (isRefused(request)) {
			return responseOf(textResponseOf({ status: request.status, text: request.message }));
		}
		const upgraded = yield* (yield* HttpServerRequest.HttpServerRequest).upgrade.pipe(Effect.option);
		if (Option.isNone(upgraded)) {
			return responseOf(textResponseOf({ status: UPGRADE_REQUIRED, text: "a room's socket is opened as a WebSocket" }));
		}
		yield* serve({ socket: upgraded.value, request });
		// Nothing is written for it: the socket has responded to the request.
		return HttpServerResponse.empty();
	});
