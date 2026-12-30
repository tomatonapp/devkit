/**
 * The addresses of the proxy, which the devkit's pages call on its first
 * port, each worked out as a response from what its route read of the
 * request. Each responds in JSON, with `message` when something was refused
 * or failed, but for an action taken, which has no body, and the socket.
 * What an address refuses fails with the status of its response
 * (`AddressRefused`).
 */
import { Data, Effect } from 'effect';
import { AUDIENCE, REVEALED } from '@tomatonapp/session-service';
import { type DevkitResponse, emptyResponseOf, jsonResponseOf, textResponseOf } from '../response.ts';
import { type Artifact, drawRoomId, type ActionSubmitted, type messageOfFailure, messageOfSessionFailure } from '../../artifacts/artifacts.ts';
import { readAppManifest, SyncSessionHasNoClock } from '../../artifacts/session_files.ts';
import { readAsyncSessionShownTo } from '../../async_session_in_database.ts';
import { MOST_SECONDS_A_REQUEST } from '../../shared/api_addresses.ts';
import type { NewRoomResponse, RoomSecondsResponse } from '../../shared/api_shapes.ts';
import type { TakenAsyncSocketRequest } from './async_room_sockets.ts';
import type { AsyncRoom, AsyncRooms } from './async_rooms.ts';
import {
	asksForClock,
	failingInWords,
	findRoom,
	type InvalidRequest,
	isPersonOrAudience,
	openAsyncRoom,
	openRoom,
	outcomeOf,
	readAs,
	readNewRoom,
	readNewRoomClock,
	readRoomView,
	readSentAction,
	type NewRoom,
	type NewRoomClock,
	type RoomsFolder,
	SecondFromQuery,
	sendRoomAction,
	ShownActorIndexFromQuery,
} from './proxy.ts';
import type { OpenSessions } from './open_sessions.ts';
import type { RoomSockets, SocketRequest } from './room_sockets.ts';

/** The most a page may send in one request, in bytes. */
export const MAX_BODY_BYTES = 1_000_000;

/** What the addresses are given: the folder of the app's rooms, the sessions of those opened with the line of each room's calls, the app's folder, the ids of its agents, the open sockets of the sync rooms, the async rooms held open, and the first port's origin, which a socket is taken from. */
export type ProxyServed = {
	readonly rooms: RoomsFolder;
	readonly sessions: OpenSessions;
	readonly appDirectory: string;
	readonly agentIds: Effect.Effect<ReadonlyArray<string>>;
	readonly sockets: RoomSockets;
	readonly asyncRooms: AsyncRooms;
	readonly siteOrigin: string;
};

/** The response to a request that changes a room and does not say it sends JSON. */
export const NOT_JSON_RESPONSE: DevkitResponse = textResponseOf({ status: 415, text: 'a request that changes a room must send JSON (Content-Type: application/json)' });

/** Whether a request says it sends JSON, by its `Content-Type`. An address that changes a room takes only such a request: a page of another site cannot say so without asking first, which this server never allows, so only the devkit's own pages change a room. */
export const saysItSendsJson = (contentType: string | undefined): boolean => (contentType ?? '').split(';')[0]?.trim().toLowerCase() === 'application/json';

/** An address refuses what it was asked: the status it responds with, and why. */
class AddressRefused extends Data.TaggedError('AddressRefused')<{ readonly status: number; readonly message: string }> {}

/** `effect`, an operation on the rooms, with what it fails or dies with refused with `status`, in words. */
const refusingWith =
	(status: number) =>
	<Value, Failure extends Parameters<typeof messageOfFailure>[0]>(effect: Effect.Effect<Value, Failure>): Effect.Effect<Value, AddressRefused> =>
		failingInWords(effect).pipe(Effect.mapError(({ message }) => new AddressRefused({ status, message })));

/** `effect`, reading what a page sent, with what cannot be read refused with 400. */
const refusingAsBadRequest = <Value>(effect: Effect.Effect<Value, InvalidRequest>): Effect.Effect<Value, AddressRefused> =>
	effect.pipe(Effect.mapError(({ message }) => new AddressRefused({ status: 400, message })));

/** `effect`, a response, with what it refused turned into a response in JSON, with `message`. */
const withRefusalsAsResponses = (effect: Effect.Effect<DevkitResponse, AddressRefused>): Effect.Effect<DevkitResponse> =>
	effect.pipe(Effect.catchTag('AddressRefused', ({ status, message }) => Effect.succeed(jsonResponseOf({ status, body: { message } }))));

/** Why one of `sceneReports` says the session ended in failure, in words, if one does. */
const failureMessageOf = (sceneReports: ReadonlyArray<{ readonly failure?: Parameters<typeof messageOfSessionFailure>[0] }>): string | undefined => {
	const failure = sceneReports.find((sceneReport) => sceneReport.failure !== undefined)?.failure;
	return failure === undefined ? undefined : messageOfSessionFailure(failure);
};

/** Opens the room `newRoom` under `roomId`, its session held to the time limits of the open sessions, and adds its session to them. */
const openRoomAndAddSession = ({ served, newRoom, roomId }: { readonly served: ProxyServed; readonly newRoom: NewRoom; readonly roomId: string }) =>
	refusingWith(400)(openRoom({ rooms: served.rooms, appDirectory: served.appDirectory, newRoom, roomId, timeLimits: served.sessions.timeLimits })).pipe(
		Effect.tap(({ artifact, session }) => Effect.sync(() => served.sessions.add({ artifact, session }))),
	);

/** Opens the room `newRoom` of an async app under `roomId`, with the clock the page asked for, which starts now. */
const openAsyncRoomAndStartClock = ({ served, newRoom, clock, roomId }: { readonly served: ProxyServed; readonly newRoom: NewRoom; readonly clock: NewRoomClock; readonly roomId: string }) =>
	refusingWith(400)(openAsyncRoom({ rooms: served.rooms, appDirectory: served.appDirectory, newRoom, clock, roomId, timeLimits: served.asyncRooms.timeLimits })).pipe(
		Effect.tap((opened) => served.asyncRooms.add(opened)),
	);

/** Opens the room a page asked for with `body`, of a sync app, in the room's line, and gives its room id, with why its session failed as its agents proceeded it, if it did. A clock is refused, which its session has none of. */
const openSyncRoomOf = ({ served, newRoom, body, roomId }: { readonly served: ProxyServed; readonly newRoom: NewRoom; readonly body: unknown; readonly roomId: string }) =>
	Effect.gen(function* () {
		if (asksForClock(body)) {
			return yield* refusingWith(400)(Effect.fail(new SyncSessionHasNoClock()));
		}
		const { artifact, sceneReports } = yield* served.sessions.inLine({ roomId, effect: openRoomAndAddSession({ served, newRoom, roomId }) });
		const message = failureMessageOf(sceneReports);
		return { roomId: artifact.roomId, ...(message === undefined ? {} : { message }) };
	});

/** Opens the room a page asked for with `body`, of an async app, in the room's line, and gives its room id. */
const openAsyncRoomOf = ({ served, newRoom, body, roomId }: { readonly served: ProxyServed; readonly newRoom: NewRoom; readonly body: unknown; readonly roomId: string }) =>
	Effect.gen(function* () {
		const clock = yield* refusingAsBadRequest(readNewRoomClock(body));
		const { artifact } = yield* served.sessions.inLine({ roomId, effect: openAsyncRoomAndStartClock({ served, newRoom, clock, roomId }) });
		return { roomId: artifact.roomId };
	});

/** The response to POST /api/rooms, given the JSON it sent (undefined when it sent none that can be read): opens a room of the type its app is of, and gives its room id; with `message` when its session failed as its agents proceeded it, as the room is kept all the same. */
export const newRoomResponseOf = ({ served, body }: { readonly served: ProxyServed; readonly body: unknown }): Effect.Effect<DevkitResponse> =>
	Effect.gen(function* () {
		const newRoom = yield* refusingAsBadRequest(readNewRoom({ body, agentIds: yield* served.agentIds }));
		const { type } = yield* refusingWith(400)(readAppManifest(served.appDirectory));
		// Opened in the room's line, which its id is drawn for first: the room is listed once its directory is made, and a page that asks for its socket meanwhile waits until its session is started and kept.
		const roomId = yield* drawRoomId;
		const opening = { served, newRoom, body, roomId };
		const opened: NewRoomResponse = yield* type === 'async' ? openAsyncRoomOf(opening) : openSyncRoomOf(opening);
		return jsonResponseOf({ status: 201, body: opened });
	}).pipe(withRefusalsAsResponses);

/** The room `roomId` names among the served rooms, and its session, of either type; refused with 404 when there is no such room, or its session cannot be opened. */
const requireRoom = ({ served, roomId }: { readonly served: Pick<ProxyServed, 'rooms' | 'sessions' | 'asyncRooms'>; readonly roomId: string }) =>
	refusingWith(404)(
		Effect.gen(function* () {
			const { artifact, start } = yield* findRoom({ rooms: served.rooms, roomId });
			if (start.type === 'async') {
				return { type: 'async' as const, room: yield* served.asyncRooms.roomOf({ artifact, start }) };
			}
			return { type: 'sync' as const, artifact, start, session: yield* served.sessions.sessionOf(artifact) };
		}),
	);

/** A sync room and its session, found. */
type SyncRoom = Extract<Effect.Success<ReturnType<typeof requireRoom>>, { readonly type: 'sync' }>;

/** The refusal of an action sent to the address of an async room: 409. */
const actionOfAsyncRoomRefused = () => new AddressRefused({ status: 409, message: 'an async room takes its actions over its socket, not at this address' });

/** Refuses the room `roomId`, with 409, when it is an async one. One that is not there is passed over, for whoever opens it to refuse. */
const checkIsNotAsyncRoom = ({ served, roomId }: { readonly served: ProxyServed; readonly roomId: string }): Effect.Effect<void, AddressRefused> =>
	outcomeOf(findRoom({ rooms: served.rooms, roomId })).pipe(Effect.flatMap(({ value }) => (value?.start.type === 'async' ? Effect.fail(actionOfAsyncRoomRefused()) : Effect.void)));

/** The actor `query` names (`?actor=<n>`), an actor's index, -1 for the audience or -2 for the revealed views; refused with 400, saying `message`, for anything else. */
const readShownActorIndex = ({ query, message }: { readonly query: URLSearchParams; readonly message: string }): Effect.Effect<number, AddressRefused> =>
	refusingAsBadRequest(readAs({ schema: ShownActorIndexFromQuery, value: query.get('actor'), message }));

/** The response to GET /api/rooms/<room id>/view?actor=<n>: what that actor, or the audience (-1), is shown and may do now, or the revealed views (-2) of a session that is over, read in the room's line; of an async room, its time, its length, the view now, and its result once it is over. */
export const viewResponseOf = ({ served, roomId, query }: { readonly served: ProxyServed; readonly roomId: string; readonly query: URLSearchParams }): Effect.Effect<DevkitResponse> =>
	Effect.gen(function* () {
		const actorIndex = yield* readShownActorIndex({ query, message: "actor is an actor's index, -1 for the audience, or -2 for the revealed views" });
		const read = Effect.gen(function* () {
			const found = yield* requireRoom({ served, roomId });
			return yield* found.type === 'async'
				? refusingWith(400)(readAsyncSessionShownTo({ service: found.room.session.service, actorIndex }))
				: refusingWith(400)(readRoomView({ session: found.session, actorIndex }));
		});
		const view = yield* served.sessions.inLine({ roomId, effect: read });
		return jsonResponseOf({ status: 200, body: view });
	}).pipe(withRefusalsAsResponses);

/** The async room `roomId` names, whose session is over: refused with 404 when there is no such room, 400 when it is a sync one, whose session has no seconds, and 409 while its session goes on. */
const requireAsyncRoomOver = ({ served, roomId }: { readonly served: ProxyServed; readonly roomId: string }) =>
	Effect.gen(function* () {
		const found = yield* requireRoom({ served, roomId });
		if (found.type === 'sync') {
			return yield* new AddressRefused({ status: 400, message: 'the session of a sync room is not kept in seconds' });
		}
		const { isOver } = yield* found.room.session.service.readStanding();
		return isOver ? found.room : yield* new AddressRefused({ status: 409, message: 'the session is not over' });
	});

/** The response to GET /api/rooms/<room id>/seconds?actor=<n>&from=<second>: what that actor, or the audience (-1), was shown in the seconds of an async room's session that is over, or the revealed view in each (-2), at most `MOST_SECONDS_A_REQUEST` from the second named, or from 0, read in the room's line. */
export const secondsResponseOf = ({ served, roomId, query }: { readonly served: ProxyServed; readonly roomId: string; readonly query: URLSearchParams }): Effect.Effect<DevkitResponse> =>
	Effect.gen(function* () {
		const read = Effect.gen(function* () {
			const room = yield* requireAsyncRoomOver({ served, roomId });
			const viewer = yield* readShownActorIndex({ query, message: "actor is an actor's index, -1 for the audience, or -2 for the revealed view" });
			const from = yield* refusingAsBadRequest(readAs({ schema: SecondFromQuery, value: query.get('from') ?? '0', message: 'from is a whole number of seconds, from 0' }));
			return yield* refusingWith(400)(room.session.service.readSeconds({ viewer, from, count: MOST_SECONDS_A_REQUEST }));
		});
		const seconds = yield* served.sessions.inLine({ roomId, effect: read });
		return jsonResponseOf({ status: 200, body: { seconds } satisfies RoomSecondsResponse });
	}).pipe(withRefusalsAsResponses);

/** Tells each socket of the room of `artifact` its own actor's live session of what an action did: of each scene report of the session proceeded after it, in order, then of the session as it stands, while it is not over. */
const tellActionSubmitted = ({ sockets, artifact, submitted }: { readonly sockets: RoomSockets; readonly artifact: Artifact; readonly submitted: ActionSubmitted }): void => {
	for (const sceneReport of submitted.sceneReports) {
		sockets.tell({ roomId: artifact.roomId, liveSessions: sceneReport.liveSessions });
	}
	if (submitted.liveSessions.length > 0) {
		sockets.tell({ roomId: artifact.roomId, liveSessions: submitted.liveSessions });
	}
};

/** Takes the action `sent` in the room `roomId`, proceeds its session once the scene is ready, and tells each socket of the room; gives the response to the action. */
const takeSentAction = ({ served, roomId, sent }: { readonly served: ProxyServed; readonly roomId: string; readonly sent: Effect.Success<ReturnType<typeof readSentAction>> }) =>
	Effect.gen(function* () {
		const found = yield* requireRoom({ served, roomId });
		if (found.type === 'async') {
			return yield* actionOfAsyncRoomRefused();
		}
		const { artifact, session } = found;
		const taken = yield* outcomeOf(sendRoomAction({ session, ...sent, listeners: served.sockets.listenersOf(artifact.roomId) }));
		if (taken.value === undefined) {
			return jsonResponseOf({ status: 400, body: { message: taken.message } });
		}
		tellActionSubmitted({ sockets: served.sockets, artifact, submitted: taken.value });
		const message = failureMessageOf(taken.value.sceneReports);
		return message === undefined ? emptyResponseOf(204) : jsonResponseOf({ status: 409, body: { message } });
	});

/**
 * The response to POST /api/rooms/<room id>/actions, given the JSON it sent:
 * submits the action for the actor and the scene the page was shown, as a
 * room takes it, proceeds the session once the scene is ready, and tells each
 * socket of the room its own actor's live session. 204, with no body, when
 * it was taken; 400 when it was not, and then no socket is told anything;
 * 409 when it was taken and the session failed as it was proceeded, which
 * every socket is told, and for an async room, which takes its actions over
 * its socket.
 */
export const sentActionResponseOf = ({ served, roomId, body }: { readonly served: ProxyServed; readonly roomId: string; readonly body: unknown }): Effect.Effect<DevkitResponse> =>
	Effect.gen(function* () {
		// Before what was sent is read, since a page of an async room sends no scene, and is to be told where its actions go.
		yield* checkIsNotAsyncRoom({ served, roomId });
		const sent = yield* refusingAsBadRequest(readSentAction(body));
		// Whom the action is told to, the action submitted, the scenes performed, and their telling, in the room's line: no socket joins the room and no other action is taken in between (`RoomSockets` takes a socket in the line too), so each socket has each scene either in its whole session or told after it, never neither and never both.
		return yield* served.sessions.inLine({ roomId, effect: takeSentAction({ served, roomId, sent }) });
	}).pipe(withRefusalsAsResponses);

/** Refuses, with 400, whoever may be shown nothing of `session` by a socket: an index that is nobody's, an agent until the session is over, and the revealed views unless it is over and has some. */
const checkMayOpenSocket = ({ start, session, actorIndex, message }: Pick<SyncRoom, 'start' | 'session'> & { readonly actorIndex: number; readonly message: string }): Effect.Effect<void, AddressRefused> =>
	Effect.gen(function* () {
		if (actorIndex === REVEALED) {
			yield* refusingWith(400)(readRoomView({ session, actorIndex }));
			return;
		}
		const isAgentOfSessionOver = start.actors[actorIndex]?.type === 'agent' && (yield* session.service.isOver());
		if (!isAgentOfSessionOver && !isPersonOrAudience({ actors: start.actors, actorIndex })) {
			return yield* new AddressRefused({ status: 400, message });
		}
	});

/** A request for the socket of a sync room for `query`'s actor, taken; refused with 400 for whoever may be shown nothing by one. */
const readSyncSocketRequest = ({ served, found, query }: { readonly served: Pick<ProxyServed, 'sessions'>; readonly found: SyncRoom; readonly query: URLSearchParams }): Effect.Effect<SocketRequest, AddressRefused> =>
	Effect.gen(function* () {
		const { artifact, start, session } = found;
		const { roomId } = artifact;
		const message = "actor is a person's index, an agent's once the session is over, -1 for the audience, or -2 for the revealed views";
		const actorIndex = yield* readShownActorIndex({ query, message });
		yield* served.sessions.inLine({ roomId, effect: checkMayOpenSocket({ start, session, actorIndex, message }) });
		// Read when the socket is taken, in the room's line, as it joins its room (`RoomSockets`).
		const taken: SocketRequest = {
			type: 'taken',
			roomId,
			actorIndex,
			readWholeSession: outcomeOf(readRoomView({ session, actorIndex })),
			inRoomLine: (effect) => served.sessions.inLine({ roomId, effect }),
		};
		return taken;
	});

/** Refuses, with 400, whoever may be shown nothing of the async room `room` by a socket: an index that is nobody's, and the revealed view until the session is over. */
const checkMayOpenAsyncSocket = ({ room: { start, session }, actorIndex, message }: { readonly room: AsyncRoom; readonly actorIndex: number; readonly message: string }): Effect.Effect<void, AddressRefused> => {
	if (actorIndex === REVEALED) {
		return refusingWith(400)(readAsyncSessionShownTo({ service: session.service, actorIndex })).pipe(Effect.asVoid);
	}
	return actorIndex === AUDIENCE || start.actors[actorIndex] !== undefined ? Effect.void : Effect.fail(new AddressRefused({ status: 400, message }));
};

/** A request for the socket of the async room `room` for `query`'s viewer, any actor, the audience or, once the session is over, the revealed view, taken; refused with 400 for anyone else. An action is taken from it only for a person (`AsyncRooms`). */
const readAsyncSocketRequest = ({
	served,
	room,
	query,
}: {
	readonly served: Pick<ProxyServed, 'sessions' | 'asyncRooms'>;
	readonly room: AsyncRoom;
	readonly query: URLSearchParams;
}): Effect.Effect<TakenAsyncSocketRequest, AddressRefused> =>
	Effect.gen(function* () {
		const { roomId } = room.artifact;
		const message = "actor is an actor's index, -1 for the audience, or -2 for the revealed view";
		const actorIndex = yield* readShownActorIndex({ query, message });
		yield* served.sessions.inLine({ roomId, effect: checkMayOpenAsyncSocket({ room, actorIndex, message }) });
		const taken: TakenAsyncSocketRequest = {
			type: 'takenAsync',
			roomId,
			actorIndex,
			readSession: outcomeOf(served.asyncRooms.readSession({ room, actorIndex })),
			inRoomLine: (effect) => served.sessions.inLine({ roomId, effect }),
			takeAction: (action) => served.asyncRooms.takeAction({ room, actorIndex, action }),
		};
		return taken;
	});

/**
 * A request to be upgraded to a socket at
 * GET /api/rooms/<room id>/socket?actor=<n>, read: taken for a person of a
 * sync room, and for an agent of it once its session is over, for any actor of
 * an async one, and in either for the audience (-1), or the revealed views (-2)
 * of a session that is over; or refused with a
 * status and why (403 for another `origin` than the first port's, 404 for no
 * such room, 400 for anyone else). A socket is not held to a page's own origin
 * as a request is, which is why `origin` is checked here.
 */
export const readRoomSocketRequest = ({
	served,
	origin,
	roomId,
	query,
}: {
	readonly served: Pick<ProxyServed, 'rooms' | 'sessions' | 'asyncRooms' | 'siteOrigin'>;
	readonly origin: string | undefined;
	readonly roomId: string;
	readonly query: URLSearchParams;
}): Effect.Effect<SocketRequest | TakenAsyncSocketRequest> =>
	Effect.gen(function* () {
		if (origin !== served.siteOrigin) {
			return yield* new AddressRefused({ status: 403, message: "a room's socket is opened only by the devkit's own pages" });
		}
		const found = yield* served.sessions.inLine({ roomId, effect: requireRoom({ served, roomId }) });
		return yield* found.type === 'async' ? readAsyncSocketRequest({ served, room: found.room, query }) : readSyncSocketRequest({ served, found, query });
	}).pipe(Effect.catchTag('AddressRefused', ({ status, message }) => Effect.succeed<SocketRequest>({ type: 'refused', status, message })));
