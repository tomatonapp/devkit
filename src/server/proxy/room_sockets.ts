/**
 * The sockets the proxy holds open: for each room, each socket a page
 * opened, with the actor it is for, which is fixed for as long as it is
 * open. It is how a room tells its pages what happens, and the only way a
 * page is given a view: whatever the page sends on its socket is not read.
 *
 * A socket is closed by the room, never left to the page: once it has been
 * sent the whole of a session that is over, and after the last message of a
 * session that ends. Nothing else about a room is held here: its session is
 * in its artifact.
 */
import { liveSessionMessageOf } from '@tomatonapp/session-controller/live-session-message';
import type { LiveSession } from '@tomatonapp/session-service';
import { Effect, Option, Queue } from 'effect';
import { HttpServerRequest, HttpServerResponse } from 'effect/http';
import * as Socket from 'effect/socket/Socket';
import { responseOf, textResponseOf } from '../response.ts';

/** The code a socket is closed with once its session is over: it was closed as it should be. */
export const CLOSED_AS_OVER = 1000;
/** The code a socket is closed with when the room cannot be read: something went wrong on the server. */
export const CLOSED_AS_UNREADABLE = 1011;

/** The whole session of a socket's actor, as it is read when the socket is taken: the live session, or why it cannot be read. */
export type WholeSession = { readonly value: LiveSession; readonly message?: undefined } | { readonly value?: undefined; readonly message: string };

/** A request to be upgraded to a socket, read: the socket of an actor of a room, taken, with how its whole session is read and how an effect is run in the line of the room's calls; or refused, with the status it gets, and why. */
export type SocketRequest =
	| {
			readonly type: 'taken';
			readonly roomId: string;
			readonly actorIndex: number;
			readonly readWholeSession: Effect.Effect<WholeSession>;
			readonly inRoomLine: <A>(effect: Effect.Effect<A>) => Effect.Effect<A>;
	  }
	| { readonly type: 'refused'; readonly status: number; readonly message: string };

type TakenSocketRequest = Extract<SocketRequest, { readonly type: 'taken' }>;

/** The status a request for a socket gets when it does not ask to be upgraded to a WebSocket. */
const UPGRADE_REQUIRED = 426;

/** A socket a page opened, among its room's: the actor it is for, and the live sessions it is still to be sent, in order. */
type Listener = {
	readonly actorIndex: number;
	readonly liveSessions: Queue.Queue<LiveSession>;
};

/** Whether `liveSession` says its session is over: it has its result, or it failed. Nothing comes after it. */
export const isOverOf = (liveSession: Pick<LiveSession, 'result' | 'failed'>): boolean => liveSession.result !== undefined || liveSession.failed !== undefined;

/** Sends `liveSession` with `writer`, as the room's one message, and closes the socket after it when the session is over. Gives whether it is still open. */
const sendLiveSession = ({ writer, liveSession }: { readonly writer: Socket.Writer; readonly liveSession: LiveSession }) =>
	Effect.gen(function* () {
		yield* writer.write(JSON.stringify(liveSessionMessageOf(liveSession)));
		if (isOverOf(liveSession)) {
			yield* writer.write(new Socket.CloseEvent(CLOSED_AS_OVER, 'the session is over'));
			return false;
		}
		return true;
	});

/** Sends `listener` each live session it is given, in order, until one says the session is over, after which the socket is closed. */
const sendUntilOver = ({ writer, listener }: { readonly writer: Socket.Writer; readonly listener: Listener }) =>
	Effect.gen(function* () {
		let isOpen = true;
		while (isOpen) {
			isOpen = yield* sendLiveSession({ writer, liveSession: yield* Queue.take(listener.liveSessions) });
		}
	});

/** Waits until the page closes the socket: reads, and passes over, whatever it sends. Every close fails the read, which ends the wait. */
const untilClosedByPage = (pull: Effect.Effect<unknown, Socket.SocketError>) => Effect.forever(pull).pipe(Effect.ignore);

/** The open sockets of every room, by room id, each with the actor it is for. */
export class RoomSockets {
	readonly #listenersByRoom = new Map<string, Set<Listener>>();

	/**
	 * Responds to a request for a socket, read (`request`): refused, with the
	 * status and words it was read with, as plain text, and no socket opens;
	 * or taken, upgraded to a WebSocket and served until it closes. A request
	 * that does not ask to be upgraded gets 426.
	 */
	respondToSocketRequest(request: SocketRequest): Effect.Effect<HttpServerResponse.HttpServerResponse, never, HttpServerRequest.HttpServerRequest> {
		const sockets = this;
		return Effect.gen(function* () {
			if (request.type === 'refused') {
				return responseOf(textResponseOf({ status: request.status, text: request.message }));
			}
			const upgraded = yield* (yield* HttpServerRequest.HttpServerRequest).upgrade.pipe(Effect.option);
			if (Option.isNone(upgraded)) {
				return responseOf(textResponseOf({ status: UPGRADE_REQUIRED, text: "a room's socket is opened as a WebSocket" }));
			}
			yield* sockets.#serve({ socket: upgraded.value, request });
			// Nothing is written for it: the socket has responded to the request.
			return HttpServerResponse.empty();
		});
	}

	/** Serves one socket, from its first message to its close: the whole session of its actor, then each live session its actor is told, until the session is over or the page closes it. */
	#serve({ socket, request }: { readonly socket: Socket.Socket; readonly request: TakenSocketRequest }) {
		const sockets = this;
		return Effect.gen(function* () {
			// Nothing the page sends is read, but a write waits until the socket's reader is had, and reading is how the page closing it is learned.
			const pull = yield* Socket.readerString(socket);
			const writer = yield* socket.writer;
			const { whole, listener } = yield* Effect.acquireRelease(sockets.#readAndJoin(request), ({ listener }) => Effect.sync(() => sockets.#letGo({ roomId: request.roomId, listener })));
			if (whole.value === undefined) {
				yield* writer.write(new Socket.CloseEvent(CLOSED_AS_UNREADABLE, whole.message.slice(0, 120)));
				return;
			}
			if (yield* sendLiveSession({ writer, liveSession: whole.value })) {
				yield* Effect.raceFirst(sendUntilOver({ writer, listener }), untilClosedByPage(pull));
			}
		}).pipe(
			// Leaving the scope closes the socket, and lets go of its listener.
			Effect.scoped,
			// A socket that fails ends alone; the others are served on.
			Effect.ignore,
		);
	}

	/**
	 * Reads the whole session of `request`'s actor and keeps a listener for it
	 * among its room's, in the line of the room's calls, which an action the
	 * room takes stands in too: each scene is either in the whole session or
	 * given to the listener, never neither and never both.
	 */
	#readAndJoin(request: TakenSocketRequest): Effect.Effect<{ readonly whole: WholeSession; readonly listener: Listener }> {
		return request.inRoomLine(request.readWholeSession.pipe(Effect.map((whole) => ({ whole, listener: this.#join(request) }))));
	}

	/** Keeps a listener for `request`'s actor among its room's. */
	#join(request: TakenSocketRequest): Listener {
		const listener: Listener = { actorIndex: request.actorIndex, liveSessions: Effect.runSync(Queue.unbounded<LiveSession>()) };
		const listeners = this.#listenersByRoom.get(request.roomId) ?? new Set();
		listeners.add(listener);
		this.#listenersByRoom.set(request.roomId, listeners);
		return listener;
	}

	/** No longer keeps `listener` among the listeners of `roomId`. */
	#letGo({ roomId, listener }: { readonly roomId: string; readonly listener: Listener }): void {
		const listeners = this.#listenersByRoom.get(roomId);
		listeners?.delete(listener);
		if (listeners?.size === 0) {
			this.#listenersByRoom.delete(roomId);
		}
	}

	/** The actors the open sockets of `roomId` are for, each once, in actor order, -1 for the audience first. */
	listenersOf(roomId: string): ReadonlyArray<number> {
		const actors = new Set([...(this.#listenersByRoom.get(roomId) ?? [])].map(({ actorIndex }) => actorIndex));
		return [...actors].sort((left, right) => left - right);
	}

	/** Gives each open socket of `roomId` its own actor's live session among `liveSessions`, which its fiber sends; a socket whose actor has none is given nothing. */
	tell({ roomId, liveSessions }: { readonly roomId: string; readonly liveSessions: ReadonlyArray<LiveSession> }): void {
		for (const listener of this.#listenersByRoom.get(roomId) ?? []) {
			const liveSession = liveSessions.find(({ actorIndex }) => actorIndex === listener.actorIndex);
			if (liveSession !== undefined) {
				Queue.offerUnsafe(listener.liveSessions, liveSession);
			}
		}
	}

	/** How many sockets of `roomId` are open. */
	countOf(roomId: string): number {
		return this.#listenersByRoom.get(roomId)?.size ?? 0;
	}
}
