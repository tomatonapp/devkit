/**
 * Artifacts: what the devkit keeps of one room on this computer. An artifact
 * is the directory `<app id>/<room id>` in the artifact directory, holding
 * `artifact.json`, who takes part and where the tomaton was read from, and
 * `room.sqlite`, the session and its agent actors, in the session service's
 * tables.
 *
 * Its functions take the directories they are given as they are given (a
 * relative one is from the process's working directory) and return Effects.
 * Nothing here prints, reads where a command was typed, or ends the
 * process.
 */
import { getRandomValues, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import {
	type ActionRefused,
	type TomatonAction,
	type TomatonFailed,
	type InvalidTomaton,
	type InvalidReason,
	independentSeedsOf,
	inTransaction,
	type LiveSession,
	type SessionFailure,
	type MigrationFailed,
	type ActionSequencerRefused,
	type RecordRefused,
	type Refused,
	rootSeedCountOf,
	type Seeds,
	type SeedsRefused,
	type ServiceRefused,
	type SceneReport,
	type UnfitStoredSession,
} from '@tomatonapp/session-service';
import { sessionDatabaseAt, openSessionDatabase } from '@tomatonapp/session-service/node';
import { Clock, Data, Effect, Schema } from 'effect';
import {
	InvalidAgentOfActor,
	type SessionInDatabase,
	openSessionInDatabase,
	proceedSession,
	resumeSessionInDatabase,
	secondsInWordsOf,
	type StartTookTooLong,
	type TimeLimits,
} from '../session_in_database.ts';
import { isRoomId, ROOM_ID_RANDOM_BYTES, roomIdOf } from './room_id.ts';

export { isRoomId } from './room_id.ts';

/** The artifact directory when the caller names none: `artifacts/` of the folder the command runs in, which `npm run` makes the folder of the `package.json` it runs from, here the root of the repository, which git ignores there. */
export const DEFAULT_ARTIFACT_DIRECTORY = join(process.cwd(), 'artifacts');

/** What a tomaton's JSON directory is named in the app's folder: the app id of a JSON directory of that name is the name of the folder it is in. */
export const SCHEMA_DIRECTORY = 'schema';
/** The file of a JSON directory that holds the tomaton. */
export const TOMATON_FILE = 'tomaton.json';
/** The directory of a JSON directory that holds the agents. */
export const AGENT_DIRECTORY = 'agents';
/** The file of an artifact that says who takes part and where the tomaton was read from. */
export const START_FILE = 'artifact.json';
/** The file of an artifact that holds its session. */
export const ROOM_DATABASE_FILE = 'room.sqlite';

/** A person's action was sent as an actor that has an agent, which sends its own actions. */
export class NotAPerson extends Data.TaggedError('NotAPerson')<{ readonly actorIndex: number }> {}
/** A file could not be read, or not as JSON. */
export class Unreadable extends Data.TaggedError('Unreadable')<{ readonly file: string; readonly reason: string }> {}
/** A file or a directory could not be written. */
export class Unwritable extends Data.TaggedError('Unwritable')<{ readonly file: string; readonly reason: string }> {}
/** An agent file is not a valid agent for the tomaton; each reason says where in the agent's JSON it is. */
export class InvalidAgentFile extends Data.TaggedError('InvalidAgentFile')<{ readonly file: string; readonly reasons: ReadonlyArray<InvalidReason> }> {}
/** An artifact's `artifact.json` does not say who takes part. */
export class InvalidStartFile extends Data.TaggedError('InvalidStartFile')<{ readonly file: string; readonly reason: string }> {}
/** What was given as a room id is not one: not a UUID version 7 written in full, in lowercase. It is never joined to a path. */
export class NotARoomId extends Data.TaggedError('NotARoomId')<{ readonly written: string }> {}
/** No artifact of the room id is in `directory`: the artifact directory, or the folder of one app in it. */
export class NoSuchRoom extends Data.TaggedError('NoSuchRoom')<{ readonly roomId: string; readonly directory: string }> {}
/** The artifact of the room id is in the folders of several apps of the artifact directory, so which is meant cannot be told. */
export class RoomOfSeveralApps extends Data.TaggedError('RoomOfSeveralApps')<{ readonly roomId: string; readonly appIds: ReadonlyArray<string> }> {}
/** A JSON directory gives no app id: the name it gives (`requireAppId`) is not a plain file name. */
export class NoAppId extends Data.TaggedError('NoAppId')<{ readonly jsonDirectory: string }> {}

/** One actor of a session as it was given to start it: a person, or the id of an agent in the JSON directory (`agents/<id>.json`). */
const GivenActor = Schema.Union([Schema.Struct({ type: Schema.Literal('person') }), Schema.Struct({ type: Schema.Literal('agent'), id: Schema.String })]);
export type GivenActor = typeof GivenActor.Type;

/** What an artifact says about itself, in `artifact.json`, written once when the artifact is made: no name, no seed, and nothing of where its session stands, which are its database's. */
export const ArtifactStart = Schema.Struct({
	/** The JSON directory the tomaton and the agents were read from, as an absolute path. */
	jsonDirectory: Schema.String,
	/** Each actor as it was given, in actor order. */
	actors: Schema.Array(GivenActor),
});
export type ArtifactStart = typeof ArtifactStart.Type;

/** The largest root seed a session may be given: each is a 32-bit number. */
export const MAX_ROOT_SEED = 2 ** 32 - 1;

/** One artifact: the app id and the room id it is kept under, and its own directory, `<app id>/<room id>` in the artifact directory. */
export interface Artifact {
	readonly appId: string;
	readonly roomId: string;
	readonly directory: string;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The JSON a file holds. Fails when it cannot be read, or not as JSON. */
const readJson = (file: string) =>
	Effect.try({
		try: (): unknown => JSON.parse(readFileSync(file, 'utf8')),
		catch: (error) => new Unreadable({ file, reason: messageOf(error) }),
	});

const writeText = ({ file, text }: { readonly file: string; readonly text: string }) =>
	Effect.try({
		try: () => writeFileSync(file, text),
		catch: (error) => new Unwritable({ file, reason: messageOf(error) }),
	});

/** A value as a JSON file is written here: with tabs, and a newline at the end. */
export const toJsonText = (value: unknown): string => `${JSON.stringify(value, null, '\t')}\n`;

/** Whether a word names a file in a directory and nothing more: it holds no path separator, and is not `.` or `..`. An agent's id must be one. */
export const isPlainFileName = (word: string): boolean => word !== '' && word !== '.' && word !== '..' && !word.includes('/') && !word.includes(sep);

/** The name the devkit gives a person who takes part: `Actor <their actor number>`, counted from 1. */
export const personNameOf = (actorIndex: number): string => `Actor ${actorIndex + 1}`;

/** The name the command line gives each actor, in actor order: a person's, as `personNameOf` gives it, or `Agent <its actor number>`. */
export const actorNamesOf = (actors: ReadonlyArray<GivenActor>): ReadonlyArray<string> =>
	actors.map((actor, actorIndex) => (actor.type === 'person' ? personNameOf(actorIndex) : `Agent ${actorIndex + 1}`));

/** The artifact of a room of an app in the artifact directory. `appId` and `roomId` must have been checked to be a plain file name and a room id: they are joined to the path as they are. */
const artifactOf = ({ artifactDirectory, appId, roomId }: { readonly artifactDirectory: string; readonly appId: string; readonly roomId: string }): Artifact => ({
	appId,
	roomId,
	directory: join(artifactDirectory, appId, roomId),
});

/** The app id a JSON directory gives, unchecked: the name of the folder it is in when it is named `schema`, and its own name otherwise. This is the one place the devkit knows how an app's folder is laid out. */
const appIdOf = (jsonDirectory: string): string => {
	const resolved = resolve(jsonDirectory);
	return basename(resolved) === SCHEMA_DIRECTORY ? basename(dirname(resolved)) : basename(resolved);
};

/** The app id of the app read from `jsonDirectory`: the name of its app's folder, as `appIdOf` gives it. Fails when that is not a plain file name, as for a JSON directory at the root of the file system. */
export const requireAppId = (jsonDirectory: string): Effect.Effect<string, NoAppId> => {
	const appId = appIdOf(jsonDirectory);
	return isPlainFileName(appId) ? Effect.succeed(appId) : Effect.fail(new NoAppId({ jsonDirectory }));
};

/** `appId`, given for an app read from `jsonDirectory`, as an app id. Fails as `requireAppId` does when it is not a plain file name, before it is joined to any path. */
const requirePlainAppId = ({ appId, jsonDirectory }: { readonly appId: string; readonly jsonDirectory: string }): Effect.Effect<string, NoAppId> =>
	isPlainFileName(appId) ? Effect.succeed(appId) : Effect.fail(new NoAppId({ jsonDirectory }));

/** `written`, as a room id. Fails when it is not one, before it is joined to any path. */
const requireRoomId = (written: string): Effect.Effect<string, NotARoomId> => (isRoomId(written) ? Effect.succeed(written) : Effect.fail(new NotARoomId({ written })));

/** The file in the JSON directory that the agent of `id` is read from. */
export const agentFileOfId = ({ jsonDirectory, id }: { readonly jsonDirectory: string; readonly id: string }): string => join(jsonDirectory, AGENT_DIRECTORY, `${id}.json`);

/** The JSON of each actor's agent in actor order, none for a person, each agent file read once. */
const readAgentInputs = ({ jsonDirectory, actors }: { readonly jsonDirectory: string; readonly actors: ReadonlyArray<GivenActor> }) => {
	const ids = [...new Set(actors.flatMap((actor) => (actor.type === 'agent' ? [actor.id] : [])))];
	return Effect.forEach(ids, (id) => readJson(agentFileOfId({ jsonDirectory, id })).pipe(Effect.map((input) => [id, input] as const))).pipe(
		Effect.map((entries) => new Map(entries)),
		Effect.map((inputs) => actors.map((actor) => (actor.type === 'agent' ? inputs.get(actor.id) : undefined))),
	);
};

/** The room ids among the names in an app's folder: every name that is a room id, sorted, which is the order the rooms were opened in. */
const roomIdsOf = (names: ReadonlyArray<string>): ReadonlyArray<string> => names.filter(isRoomId).sort();

/** A new room id, made from the time now and random bytes from the system's source of randomness. */
export const drawRoomId = Effect.gen(function* () {
	const milliseconds = yield* Clock.currentTimeMillis;
	return roomIdOf({ milliseconds, randomBytes: randomBytes(ROOM_ID_RANDOM_BYTES) });
});

/** The root seeds of a session of `actorCount` actors, drawn at random from the system's source of randomness, which is fit for secrets. */
const drawRootSeeds = (actorCount: number): Effect.Effect<ReadonlyArray<number>> => Effect.sync(() => [...getRandomValues(new Uint32Array(rootSeedCountOf(actorCount)))]);

/** The seeds a session of `actorCount` actors is started with: cut from `rootSeeds` when they are given, so that the same session is given again, and otherwise from root seeds drawn at random, so that each seed is drawn on its own. */
const makeSeeds = ({ rootSeeds, actorCount }: { readonly rootSeeds: ReadonlyArray<number> | undefined; readonly actorCount: number }) =>
	(rootSeeds === undefined ? drawRootSeeds(actorCount) : Effect.succeed(rootSeeds)).pipe(Effect.flatMap((cut) => independentSeedsOf({ actorCount, rootSeeds: cut })));

/** Makes the directory of `artifact`, with the folders above it when they are missing. Fails when the artifact's own directory is there already, so a session is never written over another. */
const makeArtifactDirectory = (artifact: Artifact) =>
	Effect.try({
		try: () => {
			mkdirSync(dirname(artifact.directory), { recursive: true });
			// Not recursive, so it fails when the directory exists.
			mkdirSync(artifact.directory);
			return artifact;
		},
		catch: (error) => new Unwritable({ file: artifact.directory, reason: messageOf(error) }),
	});

/** Removes the directory of `artifact`, which this process has just made, when its session could not be started. */
const removeArtifactDirectory = (artifact: Artifact) => Effect.sync(() => rmSync(artifact.directory, { recursive: true, force: true }));

/** The names in a directory, or none when it is missing. */
const readDirectoryNames = (directory: string) =>
	Effect.try({
		try: (): ReadonlyArray<string> => (existsSync(directory) ? readdirSync(directory) : []),
		catch: (error) => new Unreadable({ file: directory, reason: messageOf(error) }),
	});

/** The artifact of the room `roomId` in the folder of the app `appId`, an app id as `requireAppId` gives one. Fails when `roomId` is not a room id, before it is joined to a path, and when that app's folder holds no artifact of it. */
export const requireArtifactInApp = Effect.fn('requireArtifactInApp')(function* ({
	artifactDirectory,
	appId,
	roomId: written,
}: {
	readonly artifactDirectory: string;
	readonly appId: string;
	readonly roomId: string;
}) {
	const roomId = yield* requireRoomId(written);
	const artifact = artifactOf({ artifactDirectory, appId, roomId });
	const isThere = yield* Effect.sync(() => existsSync(artifact.directory));
	return isThere ? artifact : yield* Effect.fail(new NoSuchRoom({ roomId, directory: join(artifactDirectory, appId) }));
});

/** The app ids among the names in an artifact directory whose folder holds an artifact of `roomId`. */
const appIdsHoldingRoom = ({ artifactDirectory, names, roomId }: { readonly artifactDirectory: string; readonly names: ReadonlyArray<string>; readonly roomId: string }) =>
	Effect.sync(() => names.filter((appId) => existsSync(join(artifactDirectory, appId, roomId))));

/** The artifact of the room `roomId`, in whichever app's folder of the artifact directory holds it. Fails when `roomId` is not a room id, before it is joined to a path; when no app's folder holds it; and when several do. */
export const requireArtifact = Effect.fn('requireArtifact')(function* ({ artifactDirectory, roomId: written }: { readonly artifactDirectory: string; readonly roomId: string }) {
	const roomId = yield* requireRoomId(written);
	const appIds = yield* appIdsHoldingRoom({ artifactDirectory, names: yield* readDirectoryNames(artifactDirectory), roomId });
	const [appId, ...others] = appIds;
	if (appId === undefined) {
		return yield* Effect.fail(new NoSuchRoom({ roomId, directory: artifactDirectory }));
	}
	return others.length === 0 ? artifactOf({ artifactDirectory, appId, roomId }) : yield* Effect.fail(new RoomOfSeveralApps({ roomId, appIds }));
});

/** Who takes part in an artifact, as its `artifact.json` says; `undefined` for an artifact that has none. Fails when it is there and cannot be read, or does not say it. */
export const readArtifactStart = Effect.fn('readArtifactStart')(function* (artifact: Artifact) {
	const file = join(artifact.directory, START_FILE);
	if (!existsSync(file)) {
		return undefined;
	}
	const written = yield* readJson(file);
	return yield* Schema.decodeUnknownEffect(ArtifactStart)(written).pipe(Effect.mapError((error) => new InvalidStartFile({ file, reason: error.message })));
});

/** The session an artifact keeps, opened at once, as its tables were made with it, and resumed with its agent actors, held to `timeLimits` when they are given. Fails when it has no `room.sqlite`, as a room kept before rooms were databases has none, or it cannot be opened or resumed. */
export const openArtifactSession = ({ artifact, timeLimits }: { readonly artifact: Artifact; readonly timeLimits?: TimeLimits | undefined }) => {
	const file = join(artifact.directory, ROOM_DATABASE_FILE);
	return Effect.try({
		try: () => {
			if (!existsSync(file)) {
				throw new Error('there is none: the room was kept before rooms were databases, or was never started');
			}
			return sessionDatabaseAt(file);
		},
		catch: (error) => new Unreadable({ file, reason: messageOf(error) }),
	}).pipe(Effect.flatMap((database) => resumeSessionInDatabase({ database, timeLimits })));
};

/** What starting the session of a new artifact fails with that names no file, named by the file it is about: the agent file of the actor's agent in the JSON directory, as it was given. */
const toInvalidAgentFile = ({ jsonDirectory, actors, invalid }: { readonly jsonDirectory: string; readonly actors: ReadonlyArray<GivenActor>; readonly invalid: InvalidAgentOfActor }) => {
	const actor = actors[invalid.actorIndex];
	return actor?.type === 'agent' ? new InvalidAgentFile({ file: agentFileOfId({ jsonDirectory, id: actor.id }), reasons: invalid.reasons }) : invalid;
};

/** Writes the files of a new artifact, in a directory it makes where none may be, and starts its session there, held to `timeLimits` when they are given: `artifact.json`, then `room.sqlite` with its tables and the session started, in one transaction. */
const writeStartedArtifact = Effect.fn(function* ({
	artifact,
	start,
	tomatonInput,
	agentInputs,
	seeds,
	timeLimits,
}: {
	readonly artifact: Artifact;
	readonly start: ArtifactStart;
	readonly tomatonInput: unknown;
	readonly agentInputs: ReadonlyArray<unknown>;
	readonly seeds: Seeds;
	readonly timeLimits: TimeLimits | undefined;
}) {
	yield* makeArtifactDirectory(artifact);
	yield* writeText({ file: join(artifact.directory, START_FILE), text: toJsonText(start) });
	const database = yield* openSessionDatabase(join(artifact.directory, ROOM_DATABASE_FILE));
	const { session, sceneReport } = yield* openSessionInDatabase({ database, tomatonInput, agentInputs, seeds, timeLimits });
	return { session, started: sceneReport };
});

/**
 * Starts a session and keeps it as a new artifact in `artifactDirectory`, in
 * its app's folder, under a new room id, and proceeds it as far as its
 * agents take it, held to `timeLimits` when they are given. Gives the
 * artifact, its session, and each scene report: the start, then each scene
 * applied or the failure that ended the session, which is kept all the same.
 * When the session cannot be started, or its start took too long, nothing is
 * kept.
 */
export const startArtifact = Effect.fn('startArtifact')(function* ({
	jsonDirectory,
	actors,
	rootSeeds,
	artifactDirectory,
	appId: givenAppId,
	roomId: givenRoomId,
	timeLimits,
}: {
	/** Holds `tomaton.json` and `agents/<id>.json`, as an app's `schema/` folder does. */
	readonly jsonDirectory: string;
	/** Each actor in actor order; one agent may be several actors. */
	readonly actors: ReadonlyArray<GivenActor>;
	/** What the session's seeds are cut from; drawn at random when none are given. */
	readonly rootSeeds?: ReadonlyArray<number> | undefined;
	readonly artifactDirectory: string;
	/** The app id, a plain file name, for a JSON directory whose folder is not named after the app (an app's `dist/schema`); `requireAppId` gives it otherwise. */
	readonly appId?: string;
	/** The room id the artifact is kept under, drawn with `drawRoomId` by whoever must know it before the room is opened; drawn here when none is given. */
	readonly roomId?: string | undefined;
	/** How long a scene and an agent's question may take; none for as long as an advance takes. */
	readonly timeLimits?: TimeLimits | undefined;
}) {
	const appId = givenAppId === undefined ? yield* requireAppId(jsonDirectory) : yield* requirePlainAppId({ appId: givenAppId, jsonDirectory });
	const tomatonInput = yield* readJson(join(jsonDirectory, TOMATON_FILE));
	const agentInputs = yield* readAgentInputs({ jsonDirectory, actors });
	const seeds = yield* makeSeeds({ rootSeeds, actorCount: actors.length });
	const roomId = givenRoomId === undefined ? yield* drawRoomId : yield* requireRoomId(givenRoomId);
	const artifact = artifactOf({ artifactDirectory, appId, roomId });
	const start: ArtifactStart = { jsonDirectory: resolve(jsonDirectory), actors };
	const { session, started } = yield* writeStartedArtifact({ artifact, start, tomatonInput, agentInputs, seeds, timeLimits }).pipe(
		Effect.tapError((failure) => (failure._tag === 'Unwritable' && failure.file === artifact.directory ? Effect.void : removeArtifactDirectory(artifact))),
		Effect.catchTag('InvalidAgentOfActor', (invalid) => Effect.fail(toInvalidAgentFile({ jsonDirectory, actors, invalid }))),
	);
	const sceneReports: ReadonlyArray<SceneReport> = [started, ...(yield* proceedSession(session))];
	return { artifact, session, sceneReports };
});

/** What a person's action did: whether it made the scene ready, the scene reports of the session proceeded after it, and, while the session is not over, the live session of each listener as it stands after them, with no views. */
export interface ActionSubmitted {
	readonly isSceneReady: boolean;
	readonly sceneReports: ReadonlyArray<SceneReport>;
	readonly liveSessions: ReadonlyArray<LiveSession>;
}

/**
 * Submits a person's action in the session an artifact keeps, for `scene` (the
 * scene the session is at when none is given), and, once the scene is ready,
 * proceeds the session as far as its agents take it, giving each scene report
 * with the live session of each of `listeners` (the actors, or the
 * audience, that a socket is open for), and, while the session is not over,
 * their live sessions as it stands after, with no views: the agents make their
 * actions after the call that performed the scene before. An action sent as an
 * actor that has an agent is refused, and so is one the session refuses,
 * writing nothing.
 */
export const sendArtifactAction = Effect.fn('sendArtifactAction')(function* ({
	session,
	actorIndex,
	scene,
	action,
	listeners = [],
}: {
	readonly session: SessionInDatabase;
	readonly actorIndex: number;
	readonly scene?: number;
	readonly action: TomatonAction;
	readonly listeners?: ReadonlyArray<number>;
}) {
	const { database, service, agentActorServices } = session;
	if (agentActorServices.has(actorIndex)) {
		return yield* new NotAPerson({ actorIndex });
	}
	const sceneSent = scene ?? (yield* service.readSceneStanding()).scene;
	const { isSceneReady } = yield* inTransaction({ database, effect: service.submit({ actorIndex, scene: sceneSent, action }) });
	const sceneReports = isSceneReady ? yield* proceedSession({ ...session, listeners }) : [];
	const liveSessions = (yield* service.isOver()) ? [] : yield* service.readLiveSessionsWithoutViews(listeners);
	const submitted: ActionSubmitted = { isSceneReady, sceneReports, liveSessions };
	return submitted;
});

/** One artifact of an app's folder, with who takes part in it: `undefined` when it does not say, having no `artifact.json`, or one that cannot be read. */
export interface ListedArtifact {
	readonly artifact: Artifact;
	readonly start: ArtifactStart | undefined;
}

/** One artifact of an app's folder, listed: an `artifact.json` that cannot be read is listed as none, so that one artifact cannot keep the others from being listed. */
const listArtifact = (artifact: Artifact) =>
	readArtifactStart(artifact).pipe(
		Effect.catch(() => Effect.succeed(undefined)),
		Effect.map((start): ListedArtifact => ({ artifact, start })),
	);

/** Every artifact in the folder of the app `appId` in `artifactDirectory`, with who takes part in it, in the order its room ids sort, which is the order the rooms were opened. A name there that is not a room id is no room, and an empty or missing folder has none. */
export const listArtifacts = Effect.fn('listArtifacts')(function* ({ artifactDirectory, appId }: { readonly artifactDirectory: string; readonly appId: string }) {
	const roomIds = roomIdsOf(yield* readDirectoryNames(join(artifactDirectory, appId)));
	return yield* Effect.forEach(roomIds, (roomId) => listArtifact(artifactOf({ artifactDirectory, appId, roomId })));
});

/** Everything that can go wrong with an artifact's session. */
export type ArtifactFailure =
	| NotARoomId
	| NoSuchRoom
	| RoomOfSeveralApps
	| NoAppId
	| Unreadable
	| Unwritable
	| InvalidTomaton
	| InvalidAgentFile
	| InvalidAgentOfActor
	| NotAPerson
	| InvalidStartFile
	| UnfitStoredSession
	| MigrationFailed
	| TomatonFailed
	| StartTookTooLong
	| ActionRefused
	| ServiceRefused
	| Refused
	| ActionSequencerRefused
	| RecordRefused
	| SeedsRefused;

/** The reasons a tomaton or an agent is invalid, one on each line: where in its JSON, and what. */
const reasonLinesOf = (reasons: ReadonlyArray<InvalidReason>): string => reasons.map(({ path, message }) => `  ${path === '' ? '(top level)' : path}: ${message}`).join('\n');

/** What went wrong with an artifact's session, in words, as the command line prints it and the devkit's proxy responds with it. */
export const messageOfFailure = (failure: ArtifactFailure): string => {
	switch (failure._tag) {
		case 'NotARoomId':
			return `"${failure.written}" is not a room id: a room id is a UUID version 7, given in full and in lowercase, such as 017f22e2-79b0-7cc3-98c4-dc0c0c07398f`;
		case 'NoSuchRoom':
			return `there is no room ${failure.roomId} in ${failure.directory}`;
		case 'RoomOfSeveralApps':
			return `room ${failure.roomId} is kept in the folders of several apps: ${failure.appIds.join(', ')}`;
		case 'NoAppId':
			return `${failure.jsonDirectory}: gives no app id, which is the name of the folder a JSON directory called ${SCHEMA_DIRECTORY} is in, or else of the JSON directory itself`;
		case 'Unreadable':
			return `${failure.file}: cannot be read (${failure.reason})`;
		case 'Unwritable':
			return `${failure.file}: cannot be written (${failure.reason})`;
		case 'InvalidTomaton':
			return `the tomaton is invalid\n${reasonLinesOf(failure.reasons)}`;
		case 'InvalidAgentFile':
			return `${failure.file}: the agent is invalid\n${reasonLinesOf(failure.reasons)}`;
		case 'InvalidAgentOfActor':
			return `the agent of actor ${failure.actorIndex} is invalid\n${reasonLinesOf(failure.reasons)}`;
		case 'NotAPerson':
			return `refused: actor ${failure.actorIndex} is an agent, which sends its own actions`;
		case 'InvalidStartFile':
			return `${failure.file}: does not say who takes part (${failure.reason})`;
		case 'UnfitStoredSession':
			return `the room's ${ROOM_DATABASE_FILE} holds in ${failure.table} what is not kept there: ${failure.message}`;
		case 'MigrationFailed':
			return `the room's ${ROOM_DATABASE_FILE} could not be made: ${failure.message}`;
		case 'TomatonFailed':
			return `the tomaton failed at ${failure.path}: ${failure.message}`;
		case 'StartTookTooLong':
			return `the start of the session took more than ${secondsInWordsOf(failure.milliseconds)}`;
		case 'ActionRefused':
		case 'ServiceRefused':
		case 'Refused':
		case 'ActionSequencerRefused':
		case 'RecordRefused':
		case 'SeedsRefused':
			return `refused: ${failure.message}`;
	}
};

/** Why a session failed, in words, as the command line prints it and the devkit's proxy responds with it. */
export const messageOfSessionFailure = (failure: SessionFailure): string => {
	switch (failure.type) {
		case 'tomaton':
			return `the tomaton failed${failure.path === '' ? '' : ` at ${failure.path}`}: ${failure.message}`;
		case 'actor':
			return `the agent of actor ${failure.actorIndex} failed${failure.path === '' ? '' : ` at ${failure.path}`}: ${failure.message}`;
		case 'scene_limit':
			return `the session reached its limit of ${failure.sceneLimit} scenes`;
	}
};
