/**
 * The proxy: what opens a room, reads what an actor is shown, and sends a
 * person's action in it as a room does, over the artifacts of the app's
 * rooms (`RoomsFolder`), the session proceeded by its agents after each.
 *
 * What a page sends is read for its shape, with schemas, before anything is
 * done with it, and what an operation fails or dies with is put in the words
 * a page is told (`failingInWords`).
 */
import { resolve } from 'node:path';
import { type TomatonAction, AUDIENCE, REVEALED } from '@tomatonapp/session-service';
import { Data, Effect, Schema } from 'effect';
import { type GivenActor, isPlainFileName, listArtifacts, MAX_ROOT_SEED, messageOfFailure, readArtifactStart, requireArtifactInApp, sendArtifactAction, startArtifact } from '../../artifacts/artifacts.ts';
import { startAsyncArtifact } from '../../artifacts/async_artifacts.ts';
import type { AsyncTimeLimits } from '../../async_session_in_database.ts';
import { readSessionShownTo, type SessionInDatabase, type TimeLimits } from '../../session_in_database.ts';
import { COUNTDOWN_SECONDS } from '../../shared/countdown.ts';

/** The folder of an app's rooms, as the artifacts take it: the artifact directory it is in, and its own name, the app id. A room opened here is kept there, and only its rooms are listed and opened. */
export type RoomsFolder = {
	readonly artifactDirectory: string;
	readonly appId: string;
};

/** The folder of the rooms of the app `appId` in `artifactDirectory` (from where the command was typed, or absolute). Throws when the app id is not a plain file name, since it is joined to a path. */
export const roomsFolderOf = ({ artifactDirectory, appId }: { readonly artifactDirectory: string; readonly appId: string }): RoomsFolder => {
	if (!isPlainFileName(appId)) {
		throw new Error(`"${appId}" is not an app id: an app id is the name of a folder, with no path in it`);
	}
	return { artifactDirectory: resolve(artifactDirectory), appId };
};

/** A new room as a page asks for it: an actor for each place, an agent's with the actor's config, the config of the app, each config as JSON that the app is yet to take, or left out for the defaults, and the root seeds every seed of the session is cut from, or none for root seeds drawn at random. */
export type NewRoom = {
	readonly actors: ReadonlyArray<GivenActor>;
	readonly config?: unknown;
	readonly rootSeeds: ReadonlyArray<number> | undefined;
};

/** What an operation gave, or what went wrong, in words. */
export type Outcome<Value> = { readonly value: Value; readonly message?: undefined } | { readonly value?: undefined; readonly message: string };

/** What a page sent cannot be read as what it should be, and why, in words. */
export class InvalidRequest extends Data.TaggedError('InvalidRequest')<{ readonly message: string }> {}

/** A whole number from `from` to `to`. */
const wholeNumberBetween = ({ from, to }: { readonly from: number; readonly to: number }) => Schema.Int.check(Schema.isBetween({ minimum: from, maximum: to }));

/** `value` read with `schema`; `InvalidRequest` with `message` when it does not fit. */
export const readAs = <S extends Schema.Top & { readonly DecodingServices: never }>({ schema, value, message }: { readonly schema: S; readonly value: unknown; readonly message: string }): Effect.Effect<S['Type'], InvalidRequest> =>
	Schema.decodeUnknownEffect(schema)(value).pipe(Effect.mapError(() => new InvalidRequest({ message })));

/** A new room's actors as a page sends them: at least one, each read on its own (`WrittenActor`). */
const NewRoomActors = Schema.Struct({ actors: Schema.Array(Schema.Unknown).check(Schema.isNonEmpty()) });

/** A new room's root seeds as a page sends them, if it does: each a whole number from 0 to 2^32 - 1. How many a session takes is the session's to say, when the room is opened. */
const NewRoomRootSeeds = Schema.Struct({ rootSeeds: Schema.optionalKey(Schema.Array(wholeNumberBetween({ from: 0, to: MAX_ROOT_SEED }))) });

/** The config a page sends for the app or for an agent actor, if it does, whatever it is: whether it fits is the app's to say, when the room is opened. */
const ConfigSent = Schema.Struct({ config: Schema.optionalKey(Schema.Unknown) });

/** One actor of a new room as a page sends it: a person, or an agent by its id, with the actor's config. */
const WrittenActor = Schema.Union([Schema.Struct({ type: Schema.Literal('person') }), Schema.Struct({ type: Schema.Literal('agent'), id: Schema.String, ...ConfigSent.fields })]);

/** One actor of a new room as a page sent it, read: a person, or one of `agentIds`; nothing else it sent is kept. */
const readNewActor = Effect.fnUntraced(function* ({ written, agentIds, place }: { readonly written: unknown; readonly agentIds: ReadonlyArray<string>; readonly place: number }) {
	const message = `place ${place + 1} needs a person, or one of the app's agents`;
	const actor = yield* readAs({ schema: WrittenActor, value: written, message });
	if (actor.type === 'agent' && !agentIds.includes(actor.id)) {
		return yield* new InvalidRequest({ message });
	}
	const read: GivenActor = actor;
	return read;
});

/** A new room as a page sent it, read: an actor for each place, and the config of the app and root seeds if they were sent. */
export const readNewRoom = Effect.fnUntraced(function* ({ body, agentIds }: { readonly body: unknown; readonly agentIds: ReadonlyArray<string> }) {
	const { actors } = yield* readAs({ schema: NewRoomActors, value: body, message: 'a room needs an actor for each place' });
	const { rootSeeds } = yield* readAs({
		schema: NewRoomRootSeeds,
		value: body,
		message: `the root seeds are whole numbers from 0 to ${MAX_ROOT_SEED}, four for each seed of the session, or none to draw them at random`,
	});
	const read = yield* Effect.forEach(actors, (written, place) => readNewActor({ written, agentIds, place }));
	const { config } = yield* readAs({ schema: ConfigSent, value: body, message: 'a room needs an actor for each place' });
	return { actors: read, config, rootSeeds } satisfies NewRoom;
});

/** What a page asks of the clock of a new async room: how long its session lasts and how long it is counted down to, in seconds, either left out for the devkit to say. */
export type NewRoomClock = {
	readonly sessionSeconds?: number;
	readonly countdownSeconds?: number;
};

/** Whether `body` asks for a session's length or a countdown, whatever it says of them. */
export const asksForClock = (body: unknown): boolean => typeof body === 'object' && body !== null && ('sessionSeconds' in body || 'countdownSeconds' in body);

const SessionSecondsSent = Schema.Struct({ sessionSeconds: Schema.optionalKey(Schema.Int) });
const CountdownSecondsSent = Schema.Struct({ countdownSeconds: Schema.optionalKey(wholeNumberBetween({ from: COUNTDOWN_SECONDS.min, to: COUNTDOWN_SECONDS.max })) });

/** The clock of a new async room as a page sent it, read. Whether the app's sessions last that long is the app's to say, when the room is opened. */
export const readNewRoomClock = Effect.fnUntraced(function* (body: unknown) {
	const clock: NewRoomClock = {
		...(yield* readAs({ schema: SessionSecondsSent, value: body, message: "a session's length is a whole number of seconds" })),
		...(yield* readAs({ schema: CountdownSecondsSent, value: body, message: `the countdown is a whole number of seconds from ${COUNTDOWN_SECONDS.min} to ${COUNTDOWN_SECONDS.max}` })),
	};
	return clock;
});

/** An action as a page sends it: the actor who sends it and the scene it is for, each a whole number, and the action. */
const SentActionShape = Schema.Struct({
	actorIndex: wholeNumberBetween({ from: 0, to: Number.MAX_SAFE_INTEGER }),
	scene: wholeNumberBetween({ from: 1, to: Number.MAX_SAFE_INTEGER }),
	action: Schema.optionalKey(Schema.Unknown),
});

/** An action: a JSON object, as the tomaton's action always is, whose fit to the tomaton is the tomaton's to say. */
const ActionObject = Schema.Record(Schema.String, Schema.Unknown);

/** An action as a page sent it, with the actor and the scene it is for, read; nothing else it sent is kept. */
export const readSentAction = Effect.fnUntraced(function* (body: unknown) {
	const { actorIndex, scene, action } = yield* readAs({ schema: SentActionShape, value: body, message: 'an action is sent with the index of its actor and the scene it was sent for' });
	const sent: { readonly actorIndex: number; readonly scene: number; readonly action: TomatonAction } = { actorIndex, scene, action: yield* readAs({ schema: ActionObject, value: action, message: 'an action is a JSON object' }) };
	return sent;
});

/** An actor's index, `AUDIENCE` for the audience, or `REVEALED` for the revealed views, as an address names it (`?actor=<n>`). */
export const ShownActorIndexFromQuery = Schema.Trim.check(Schema.isNonEmpty()).pipe(
	Schema.decodeTo(Schema.NumberFromString.check(Schema.isInt(), Schema.isBetween({ minimum: REVEALED, maximum: Number.MAX_SAFE_INTEGER }))),
);

/** The second an address names (`?from=<second>`), a whole number from 0. */
export const SecondFromQuery = Schema.Trim.check(Schema.isNonEmpty()).pipe(Schema.decodeTo(Schema.NumberFromString.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }))));

/** Whether `actorIndex` is a person of the room whose session was started with `actors`, or `AUDIENCE`: whom a sync room's socket is opened for while the session goes on, since an agent's views are shown only once it is over. */
export const isPersonOrAudience = ({ actors, actorIndex }: { readonly actors: ReadonlyArray<{ readonly type: string }>; readonly actorIndex: number }): boolean =>
	actorIndex === AUDIENCE || actors[actorIndex]?.type === 'person';

/** What an operation died with, in words. */
const messageOfDefect = (defect: unknown): string => `something went wrong: ${defect instanceof Error ? defect.message : String(defect)}`;

/** An operation on the rooms failed, or died, and why, in words: what a page is told. */
export class RoomOperationFailed extends Data.TaggedError('RoomOperationFailed')<{ readonly message: string }> {}

/** `effect`, an operation on the rooms, with whatever it fails or dies with put in words (`RoomOperationFailed`). */
export const failingInWords = <Value, Failure extends Parameters<typeof messageOfFailure>[0]>(effect: Effect.Effect<Value, Failure>): Effect.Effect<Value, RoomOperationFailed> =>
	effect.pipe(
		Effect.catch((failure) => Effect.fail(new RoomOperationFailed({ message: messageOfFailure(failure) }))),
		Effect.catchDefect((defect) => Effect.fail(new RoomOperationFailed({ message: messageOfDefect(defect) }))),
	);

/** The outcome of `effect`: its value, or what it failed with in words, a defect included. */
export const outcomeOf = <Value, Failure extends Parameters<typeof messageOfFailure>[0]>(effect: Effect.Effect<Value, Failure>): Effect.Effect<Outcome<Value>> =>
	failingInWords(effect).pipe(
		Effect.map((value): Outcome<Value> => ({ value })),
		Effect.catchTag('RoomOperationFailed', ({ message }) => Effect.succeed<Outcome<Value>>({ message })),
	);

/** Opens a room of the app in `appDirectory`, kept in `rooms` under `roomId` (drawn when none is given), as `tomaton:start` would: with seeds cut from the root seeds of `newRoom`, or from root seeds drawn at random when it has none, and the session, held to `timeLimits` when they are given, proceeded by its agents. */
export const openRoom = ({
	rooms,
	appDirectory,
	newRoom,
	roomId,
	timeLimits,
}: {
	readonly rooms: RoomsFolder;
	readonly appDirectory: string;
	readonly newRoom: NewRoom;
	readonly roomId?: string | undefined;
	readonly timeLimits?: TimeLimits | undefined;
}) => startArtifact({ appDirectory, ...newRoom, artifactDirectory: rooms.artifactDirectory, appId: rooms.appId, roomId, timeLimits });

/** Opens a room of the async app in `appDirectory`, as `openRoom` does a sync app's, for the length and with the countdown `clock` asks for, or the app's longest and 5 seconds. No tick of its session is performed. */
export const openAsyncRoom = ({
	rooms,
	appDirectory,
	newRoom,
	clock: { sessionSeconds, countdownSeconds = COUNTDOWN_SECONDS.whenNotGiven },
	roomId,
	timeLimits,
}: {
	readonly rooms: RoomsFolder;
	readonly appDirectory: string;
	readonly newRoom: NewRoom;
	readonly clock: NewRoomClock;
	readonly roomId?: string | undefined;
	readonly timeLimits?: AsyncTimeLimits | undefined;
}) =>
	startAsyncArtifact({
		appDirectory,
		...newRoom,
		artifactDirectory: rooms.artifactDirectory,
		appId: rooms.appId,
		roomId,
		sessionSeconds,
		countdownSeconds,
		timeLimits,
	});

/** The room `roomId` names in `rooms`, with who takes part in it. Fails when it is not a room id of a room there, or the room says nothing of who takes part. */
export const findRoom = ({ rooms, roomId }: { readonly rooms: RoomsFolder; readonly roomId: string }) =>
	Effect.gen(function* () {
		const artifact = yield* requireArtifactInApp({ ...rooms, roomId });
		const start = yield* readArtifactStart(artifact);
		return start === undefined ? yield* Effect.die(new Error(`room ${roomId} says nothing of who takes part`)) : { artifact, start };
	});

/** The rooms in `rooms`, the latest opened first, each that says who takes part. */
export const listRooms = (rooms: RoomsFolder) => listArtifacts(rooms).pipe(Effect.map((listed) => listed.filter(({ start }) => start !== undefined).reverse()));

/** What actor `actorIndex` of the room's session, or the audience, is shown and may do now, with every view so far; or the revealed views, once it is over. */
export const readRoomView = ({ session, actorIndex }: { readonly session: SessionInDatabase; readonly actorIndex: number }) => readSessionShownTo({ service: session.service, actorIndex });

/** Submits a person's action in the room's session, for the scene they were shown, as a room takes one: once the scene is ready the session is proceeded by its agents, and the live session of each of `listeners` is given in each scene report, or as the session stands when no scene was performed. */
export const sendRoomAction = ({
	session,
	actorIndex,
	scene,
	action,
	listeners,
}: {
	readonly session: SessionInDatabase;
	readonly actorIndex: number;
	readonly scene: number;
	readonly action: TomatonAction;
	readonly listeners: ReadonlyArray<number>;
}) => sendArtifactAction({ session, actorIndex, scene, action, listeners });
