/**
 * The addresses of the proxy, which the devkit's pages call on its first
 * port, each worked out as a response from what its route read of the
 * request. Each responds in JSON, with `message` when something was refused
 * or failed, but for an action taken, which has no body, and the socket.
 * What an address refuses fails with the status of its response
 * (`AddressRefused`).
 */
import { Data, Effect } from 'effect';
import { REVEALED } from '@tomatonapp/session-service';
import { type DevkitResponse, emptyResponseOf, jsonResponseOf, textResponseOf } from '../response.ts';
import { type Artifact, drawRoomId, type ActionSubmitted, type messageOfFailure, messageOfSessionFailure } from '../../artifacts/artifacts.ts';
import {
	failingInWords,
	findRoom,
	type InvalidRequest,
	isPersonOrAudience,
	openRoom,
	outcomeOf,
	readAs,
	readNewRoom,
	readRoomView,
	readSentAction,
	type NewRoom,
	type RoomsFolder,
	sendRoomAction,
	ShownActorIndexFromQuery,
} from './proxy.ts';
import type { OpenSessions } from './open_sessions.ts';
import type { RoomSockets, SocketRequest } from './room_sockets.ts';

/** The most a page may send in one request, in bytes. */
export const MAX_BODY_BYTES = 1_000_000;

/** What the addresses are given: the folder of the app's rooms, the sessions of those opened with the line of each room's calls, the app's folder, the ids of its agents, the open sockets of the rooms, and the first port's origin, which a socket is taken from. */
export type ProxyServed = {
	readonly rooms: RoomsFolder;
	readonly sessions: OpenSessions;
	readonly appDirectory: string;
	readonly agentIds: Effect.Effect<ReadonlyArray<string>>;
	readonly sockets: RoomSockets;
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

/** The response to POST /api/rooms, given the JSON it sent (undefined when it sent none that can be read): opens a room, and gives its room id; with `message` when its session failed as its agents proceeded it, as the room is kept all the same. */
export const newRoomResponseOf = ({ served, body }: { readonly served: ProxyServed; readonly body: unknown }): Effect.Effect<DevkitResponse> =>
	Effect.gen(function* () {
		const newRoom = yield* refusingAsBadRequest(readNewRoom({ body, agentIds: yield* served.agentIds }));
		const roomId = yield* drawRoomId;
		// Opened in the room's line, which its id is drawn for first: the room is listed once its directory is made, and a page that asks for its socket meanwhile waits until its session is started, proceeded and kept.
		const { artifact, sceneReports } = yield* served.sessions.inLine({ roomId, effect: openRoomAndAddSession({ served, newRoom, roomId }) });
		const message = failureMessageOf(sceneReports);
		return jsonResponseOf({ status: 201, body: { roomId: artifact.roomId, ...(message === undefined ? {} : { message }) } });
	}).pipe(withRefusalsAsResponses);

/** The room `roomId` names among the served rooms, and its session; refused with 404 when there is no such room, or its session cannot be opened. */
const requireRoomSession = ({ served, roomId }: { readonly served: Pick<ProxyServed, 'rooms' | 'sessions'>; readonly roomId: string }) =>
	refusingWith(404)(
		Effect.gen(function* () {
			const { artifact, start } = yield* findRoom({ rooms: served.rooms, roomId });
			return { artifact, start, session: yield* served.sessions.sessionOf(artifact) };
		}),
	);

/** The actor `query` names (`?actor=<n>`), an actor's index, -1 for the audience or -2 for the revealed views; refused with 400, saying `message`, for anything else. */
const readShownActorIndex = ({ query, message }: { readonly query: URLSearchParams; readonly message: string }): Effect.Effect<number, AddressRefused> =>
	refusingAsBadRequest(readAs({ schema: ShownActorIndexFromQuery, value: query.get('actor'), message }));

/** The response to GET /api/rooms/<room id>/view?actor=<n>: what that actor, or the audience (-1), is shown and may do now, or the revealed views (-2) of a session that is over, read in the room's line. */
export const viewResponseOf = ({ served, roomId, query }: { readonly served: ProxyServed; readonly roomId: string; readonly query: URLSearchParams }): Effect.Effect<DevkitResponse> =>
	Effect.gen(function* () {
		const actorIndex = yield* readShownActorIndex({ query, message: "actor is an actor's index, -1 for the audience, or -2 for the revealed views" });
		const read = Effect.gen(function* () {
			const { session } = yield* requireRoomSession({ served, roomId });
			return yield* refusingWith(400)(readRoomView({ session, actorIndex }));
		});
		const view = yield* served.sessions.inLine({ roomId, effect: read });
		return jsonResponseOf({ status: 200, body: view });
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
		const { artifact, session } = yield* requireRoomSession({ served, roomId });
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
 * every socket is told.
 */
export const sentActionResponseOf = ({ served, roomId, body }: { readonly served: ProxyServed; readonly roomId: string; readonly body: unknown }): Effect.Effect<DevkitResponse> =>
	Effect.gen(function* () {
		const sent = yield* refusingAsBadRequest(readSentAction(body));
		// Whom the action is told to, the action submitted, the scenes performed, and their telling, in the room's line: no socket joins the room and no other action is taken in between (`RoomSockets` takes a socket in the line too), so each socket has each scene either in its whole session or told after it, never neither and never both.
		return yield* served.sessions.inLine({ roomId, effect: takeSentAction({ served, roomId, sent }) });
	}).pipe(withRefusalsAsResponses);

/** Refuses, with 400, whoever may be shown nothing of `session` by a socket: an agent, an index that is nobody's, and the revealed views unless the session is over and has some. */
const checkMayOpenSocket = ({ start, session, actorIndex, message }: Pick<Effect.Success<ReturnType<typeof requireRoomSession>>, 'start' | 'session'> & { readonly actorIndex: number; readonly message: string }): Effect.Effect<void, AddressRefused> => {
	if (actorIndex === REVEALED) {
		return refusingWith(400)(readRoomView({ session, actorIndex })).pipe(Effect.asVoid);
	}
	return isPersonOrAudience({ actors: start.actors, actorIndex }) ? Effect.void : Effect.fail(new AddressRefused({ status: 400, message }));
};

/**
 * A request to be upgraded to a socket at
 * GET /api/rooms/<room id>/socket?actor=<n>, read: taken for a person of
 * the room, the audience (-1), or the revealed views (-2) of a session that is
 * over, or refused with a status and why (403 for another `origin` than the
 * first port's, 404 for no such room, 400 for anyone else). A socket is not held to a page's own origin as a
 * request is, which is why `origin` is checked here.
 */
export const readRoomSocketRequest = ({
	served,
	origin,
	roomId,
	query,
}: {
	readonly served: Pick<ProxyServed, 'rooms' | 'sessions' | 'siteOrigin'>;
	readonly origin: string | undefined;
	readonly roomId: string;
	readonly query: URLSearchParams;
}): Effect.Effect<SocketRequest> =>
	Effect.gen(function* () {
		if (origin !== served.siteOrigin) {
			return yield* new AddressRefused({ status: 403, message: "a room's socket is opened only by the devkit's own pages" });
		}
		const { artifact, start, session } = yield* served.sessions.inLine({ roomId, effect: requireRoomSession({ served, roomId }) });
		const message = "actor is a person's index, -1 for the audience, or -2 for the revealed views";
		const actorIndex = yield* readShownActorIndex({ query, message });
		yield* served.sessions.inLine({ roomId, effect: checkMayOpenSocket({ start, session, actorIndex, message }) });
		// Read when the socket is taken, in the room's line, as it joins its room (`RoomSockets`).
		const taken: SocketRequest = {
			type: 'taken',
			roomId: artifact.roomId,
			actorIndex,
			readWholeSession: outcomeOf(readRoomView({ session, actorIndex })),
			inRoomLine: (effect) => served.sessions.inLine({ roomId: artifact.roomId, effect }),
		};
		return taken;
	}).pipe(Effect.catchTag('AddressRefused', ({ status, message }) => Effect.succeed<SocketRequest>({ type: 'refused', status, message })));
