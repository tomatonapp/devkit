/**
 * The open sockets of the async rooms, as `room_sockets.ts` holds the sync
 * ones': each with the viewer it is for, an actor or the audience. The room
 * tells its pages how the session stands and each view over them, and, unlike
 * a sync room, takes from them the actions they send.
 *
 * What a socket sends that is no action is passed over, and whether the room
 * takes the action is the room's to say (`async_rooms.ts`). A socket is
 * closed by the room once it has been sent a session that is over.
 */
import { type AsyncRoomMessage, type AsyncSession, asyncSessionMessageOf, asyncViewMessageOf, readAsyncActionMessage } from '@tomatonapp/session-controller/async-room-messages';
import type { TickReport, TomatonAction } from '@tomatonapp/session-service';
import { Effect, Queue } from 'effect';
import type { HttpServerRequest, HttpServerResponse } from 'effect/http';
import * as Socket from 'effect/socket/Socket';
import { CLOSED_AS_OVER, CLOSED_AS_UNREADABLE, type RefusedSocketRequest, respondWithSocket } from './socket_upgrade.ts';

/** How the session stands for a socket's viewer, as it is read when the socket is taken, or why it cannot be read. */
type SessionRead = { readonly value: AsyncSession; readonly message?: undefined } | { readonly value?: undefined; readonly message: string };

/** A request for a socket of an async room, taken: whom it is for, how the session is read for them, how an effect is run in the line of the room's calls, and what is done with an action the socket sends. */
export type TakenAsyncSocketRequest = {
	readonly type: 'takenAsync';
	readonly roomId: string;
	readonly actorIndex: number;
	readonly readSession: Effect.Effect<SessionRead>;
	readonly inRoomLine: <A>(effect: Effect.Effect<A>) => Effect.Effect<A>;
	readonly takeAction: (action: TomatonAction) => Effect.Effect<void>;
};

/** A socket a page opened, among its room's: the viewer it is for, and the messages it is still to be sent, in order. */
type Listener = {
	readonly actorIndex: number;
	readonly messages: Queue.Queue<AsyncRoomMessage>;
};

/** Whether `message` says the session is over. Nothing comes after it. */
const isLastMessage = (message: AsyncRoomMessage): boolean => message.type === 'asyncSession' && (message.result !== undefined || message.failed !== undefined);

/** Sends `listener` each message it is given, in order, until one says the session is over, and then closes the socket. */
const sendUntilOver = ({ writer, listener }: { readonly writer: Socket.Writer; readonly listener: Listener }) =>
	Effect.gen(function* () {
		let isOpen = true;
		while (isOpen) {
			const message = yield* Queue.take(listener.messages);
			yield* writer.write(JSON.stringify(message));
			isOpen = !isLastMessage(message);
		}
		yield* writer.write(new Socket.CloseEvent(CLOSED_AS_OVER, 'the session is over'));
	});

/** Has the room take each action among the messages the page sends, and passes over anything else, until the page closes the socket, which fails the read. */
const takeActionsUntilClosed = ({ pull, takeAction }: { readonly pull: Effect.Effect<ReadonlyArray<string>, Socket.SocketError>; readonly takeAction: TakenAsyncSocketRequest['takeAction'] }) =>
	pull.pipe(
		Effect.map((texts) =>
			texts.flatMap((text) => {
				const message = readAsyncActionMessage(text);
				return message === undefined ? [] : [message.action];
			}),
		),
		Effect.flatMap((actions) => Effect.forEach(actions, takeAction, { discard: true })),
		Effect.forever,
		Effect.ignore,
	);

export class AsyncRoomSockets {
	readonly #listenersByRoom = new Map<string, Set<Listener>>();

	/** Responds to a request for a socket of an async room, read (`request`): refused in words, or taken and served until it closes. */
	respondToSocketRequest(request: TakenAsyncSocketRequest | RefusedSocketRequest): Effect.Effect<HttpServerResponse.HttpServerResponse, never, HttpServerRequest.HttpServerRequest> {
		return respondWithSocket({ request, serve: (taken) => this.#serve(taken) });
	}

	/** Serves one socket, from how the session stands for its viewer to its close. */
	#serve({ socket, request }: { readonly socket: Socket.Socket; readonly request: TakenAsyncSocketRequest }): Effect.Effect<void> {
		const sockets = this;
		return Effect.gen(function* () {
			// Taken before anything is written, since a write waits until the socket's reader is had.
			const pull = yield* Socket.readerString(socket);
			const writer = yield* socket.writer;
			const { read, listener } = yield* Effect.acquireRelease(sockets.#readAndJoin(request), ({ listener }) => Effect.sync(() => sockets.#letGo({ roomId: request.roomId, listener })));
			if (read.value === undefined) {
				yield* writer.write(new Socket.CloseEvent(CLOSED_AS_UNREADABLE, read.message.slice(0, 120)));
				return;
			}
			yield* Effect.raceFirst(sendUntilOver({ writer, listener }), takeActionsUntilClosed({ pull, takeAction: request.takeAction }));
		}).pipe(
			// Leaving the scope closes the socket, and lets go of its listener.
			Effect.scoped,
			// A socket that fails ends alone; the others are served on.
			Effect.ignore,
		);
	}

	/** Reads how the session stands for `request`'s viewer, as the first message of a listener kept among its room's, in the line of the room's calls, which each tick stands in too: a view is either in that message or told after it. */
	#readAndJoin(request: TakenAsyncSocketRequest): Effect.Effect<{ readonly read: SessionRead; readonly listener: Listener }> {
		return request.inRoomLine(
			request.readSession.pipe(
				Effect.map((read) => {
					const listener = this.#join(request);
					if (read.value !== undefined) {
						Queue.offerUnsafe(listener.messages, asyncSessionMessageOf(read.value));
					}
					return { read, listener };
				}),
			),
		);
	}

	/** Keeps a listener for `request`'s viewer among its room's. */
	#join({ roomId, actorIndex }: TakenAsyncSocketRequest): Listener {
		const listener: Listener = { actorIndex, messages: Effect.runSync(Queue.unbounded<AsyncRoomMessage>()) };
		const listeners = this.#listenersByRoom.get(roomId) ?? new Set();
		listeners.add(listener);
		this.#listenersByRoom.set(roomId, listeners);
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

	/** The viewers the open sockets of `roomId` are for, each once. */
	viewersOf(roomId: string): ReadonlyArray<number> {
		return [...new Set([...(this.#listenersByRoom.get(roomId) ?? [])].map(({ actorIndex }) => actorIndex))];
	}

	/** Tells each open socket of `roomId` how the session stands for its viewer, from `asyncSessions`, one for each of `viewersOf`. */
	tellSessions({ roomId, asyncSessions }: { readonly roomId: string; readonly asyncSessions: ReadonlyArray<AsyncSession> }): void {
		this.#tell({ roomId, messageFor: (viewer) => asyncSessions.filter(({ actorIndex }) => actorIndex === viewer).map(asyncSessionMessageOf)[0] });
	}

	/** Tells each open socket of `roomId` the view of its viewer at the tick of `tickReport`, if it changed. */
	tellViews({ roomId, tickReport: { elapsedMilliseconds, changedViews } }: { readonly roomId: string; readonly tickReport: TickReport }): void {
		this.#tell({
			roomId,
			messageFor: (viewer) => changedViews.filter((changed) => changed.viewer === viewer).map(({ view }) => asyncViewMessageOf({ elapsedMilliseconds, view }))[0],
		});
	}

	/** Gives each open socket of `roomId` the message for its viewer, if there is one, which its fiber sends. */
	#tell({ roomId, messageFor }: { readonly roomId: string; readonly messageFor: (viewer: number) => AsyncRoomMessage | undefined }): void {
		for (const { actorIndex, messages } of this.#listenersByRoom.get(roomId) ?? []) {
			const message = messageFor(actorIndex);
			if (message !== undefined) {
				Queue.offerUnsafe(messages, message);
			}
		}
	}
}
