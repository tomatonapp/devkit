/**
 * Proceeds a session one action at a time from the command line, kept as
 * an artifact between actions, so that a person can take part among agents.
 * With an agent as every actor, `npm run tomaton:start` proceeds the whole
 * session. Each command is a program of its own, which runs it
 * (`runSessionCommand`):
 *
 *   npm run tomaton:start -- <app folder> <actor>... [--config <config as JSON>] [--session-seconds <n>] [--seed <root seeds>] [--artifacts <dir>]       (session_start.ts)
 *   npm run tomaton:continue -- <room id> <actor index> <action as JSON> [--artifacts <dir>]      (session_continue.ts)
 *   npm run tomaton:view -- <room id> <actor index | audience | revealed> [--artifacts <dir>]               (session_view.ts)
 *   npm run tomaton:record -- <room id> [--artifacts <dir>]                                      (session_record.ts)
 *
 * An actor is `person`, or the number of an agent, with that actor's config as
 * JSON as the next word where it is not the agent's defaults.
 *
 * What is typed is read here, for a session of either type, and what is done
 * for a sync one; an async one's is in `async_session_commands.ts`. Of an async
 * app a whole session is run at once, among agents alone, so `tomaton:continue`
 * is none of its.
 *
 * An app needs no more than its `manifest.json` and its `schema/` to be run
 * here. Every action runs in a process of its own, from what the artifact keeps,
 * with no time limit: a call goes on until it ends or reaches the session
 * service's limit of states.
 * Each exits with 0 when the session is where it was asked to be, 1 when a
 * file is not valid, something was refused, or the session failed (what was
 * applied before the failure is kept), and 2 when the command was not
 * understood.
 */
import { type TomatonAction, type SessionRecord, toJsonLines, type SceneReport, AUDIENCE, REVEALED } from '@tomatonapp/session-service';
import { Console, Data, Effect, Schema } from 'effect';
import {
	type Artifact,
	DEFAULT_ARTIFACT_DIRECTORY,
	type GivenActor,
	isRoomId,
	MAX_ROOT_SEED,
	messageOfFailure,
	messageOfSessionFailure,
	NotARoomId,
	openArtifactSession,
	actorNamesOf,
	readArtifactStart,
	requireArtifact,
	sendArtifactAction,
	startArtifact,
} from '../artifacts/artifacts.ts';
import { isAgentNumberWritten, readAppManifest, SyncSessionHasNoClock } from '../artifacts/session_files.ts';
import { readSessionShownTo, type SessionInDatabase } from '../session_in_database.ts';
import { printAsyncRecord, printAsyncSession, startAsyncAndReport } from './async_session_commands.ts';
import { CommandRefused, headlineOf, SessionFailed, type StartAsked } from './session_words.ts';

const USAGE = [
	'usage: npm run tomaton:start -- <app folder> <actor>... [--config <config as JSON>] [--session-seconds <n>] [--seed <root seeds>] [--artifacts <dir>]',
	'       npm run tomaton:continue -- <room id> <actor index> <action as JSON> [--artifacts <dir>]',
	'       npm run tomaton:view -- <room id> <actor index | audience | revealed> [--artifacts <dir>]',
	'       npm run tomaton:record -- <room id> [--artifacts <dir>]',
].join('\n');

/** The commands, each run by a program of its own. */
export type SessionCommand = 'start' | 'continue' | 'view' | 'record';

/** The word of an actor who is a person. */
const PERSON_WORD = 'person';
/** The word `tomaton:view` is given for someone not taking part, in place of an actor index. */
const AUDIENCE_WORD = 'audience';
/** The word typed for the revealed views of a session that is over. */
const REVEALED_WORD = 'revealed';

/** What is chosen for the session, of the app. */
const CONFIG_OPTION = '--config';
/** How long a session of an async app lasts, in seconds. */
const SESSION_SECONDS_OPTION = '--session-seconds';
const SEED_OPTION = '--seed';
const ARTIFACTS_OPTION = '--artifacts';

class Misused extends Data.TaggedError('Misused')<{ readonly reason: string }> {}

const misused = (reason: string) => Effect.fail(new Misused({ reason }));

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const requireWholeNumber = ({ what, written, atLeast }: { readonly what: string; readonly written: string | undefined; readonly atLeast: number }) => {
	const count = Number(written);
	return written !== undefined && written !== '' && Number.isSafeInteger(count) && count >= atLeast ? Effect.succeed(count) : misused(`${what} needs a whole number of at least ${atLeast}`);
};

/** What was typed after a command: the words that are not options, in order, and the word typed after each option. Fails on an option the command does not have. */
const readTyped = Effect.fn(function* ({ words, options }: { readonly words: ReadonlyArray<string>; readonly options: ReadonlyArray<string> }) {
	const positionalWords: Array<string> = [];
	const optionValues = new Map<string, string | undefined>();
	for (let index = 0; index < words.length; index++) {
		const word = words[index] ?? '';
		if (options.includes(word)) {
			optionValues.set(word, words[++index]);
		} else if (word.startsWith('--')) {
			return yield* misused(`there is no option ${word}`);
		} else {
			positionalWords.push(word);
		}
	}
	return { positionalWords, optionValues };
});

/** Whether `written` is one root seed written out: a whole number from 0 to 2^32 - 1, in digits. */
const isRootSeedWritten = (written: string): boolean => /^\d+$/.test(written) && Number(written) <= MAX_ROOT_SEED;

/** The root seeds typed after `--seed`, whole numbers separated by commas, or `undefined` when the option was not typed, for root seeds drawn at random. How many a session takes is not checked here: it is the session's to say, when the artifact is started. */
const readRootSeeds = (optionValues: ReadonlyMap<string, string | undefined>) => {
	if (!optionValues.has(SEED_OPTION)) {
		return Effect.succeed(undefined);
	}
	const written = (optionValues.get(SEED_OPTION) ?? '').split(',').map((part) => part.trim());
	return written.every(isRootSeedWritten)
		? Effect.succeed(written.map(Number))
		: misused(`${SEED_OPTION} needs root seeds: whole numbers from 0 to ${MAX_ROOT_SEED}, separated by commas, four for each seed of the session`);
};

/** The artifact directory typed after `--artifacts`, or `DEFAULT_ARTIFACT_DIRECTORY` when the option was not typed. Fails when the option has no directory after it. */
const requireArtifactDirectory = (optionValues: ReadonlyMap<string, string | undefined>) => {
	if (!optionValues.has(ARTIFACTS_OPTION)) {
		return Effect.succeed(DEFAULT_ARTIFACT_DIRECTORY);
	}
	const written = optionValues.get(ARTIFACTS_OPTION);
	return written === undefined || written === '' || written.startsWith('--') ? misused(`${ARTIFACTS_OPTION} needs the name of a directory`) : Effect.succeed(written);
};

/** The JSON `written`, which is `what`. It is read with `JSON.parse`, whose words say where it goes wrong, which a schema's do not. */
const readJsonWord = ({ what, written }: { readonly what: string; readonly written: string }): Effect.Effect<unknown, Misused> =>
	Effect.try({ try: () => JSON.parse(written) as unknown, catch: (error) => new Misused({ reason: `${what} is not JSON: ${messageOf(error)}` }) });

/** The config of the app typed after `--config`, as JSON, or `undefined` when the option was not typed, for the app's defaults. Whether the app takes it is not checked here. */
const readAppConfig = (optionValues: ReadonlyMap<string, string | undefined>): Effect.Effect<unknown, Misused> =>
	optionValues.has(CONFIG_OPTION) ? readJsonWord({ what: 'the config of the app', written: optionValues.get(CONFIG_OPTION) ?? '' }) : Effect.succeed(undefined);

/** The actor one word of `tomaton:start` stands for: a person, for `person`, or the agent whose number the word is. Fails on any other word. */
const readActorWord = (word: string) => {
	if (word === PERSON_WORD) {
		return Effect.succeed<GivenActor>({ type: 'person' });
	}
	return isAgentNumberWritten(word) ? Effect.succeed<GivenActor>({ type: 'agent', id: word }) : misused(`"${word}" is no actor: an actor is \`${PERSON_WORD}\`, or the number of an agent, from 0`);
};

/** The actors typed: each a word, and, right after an agent's, that actor's config as JSON, a word that begins with `{`, if one was typed. */
const readActorWords = Effect.fn(function* (words: ReadonlyArray<string>) {
	const actors: Array<GivenActor> = [];
	for (const word of words) {
		const last = actors.at(-1);
		if (!word.startsWith('{')) {
			actors.push(yield* readActorWord(word));
		} else if (last?.type === 'agent' && last.config === undefined) {
			actors[actors.length - 1] = { ...last, config: yield* readJsonWord({ what: `the config of actor ${actors.length - 1}`, written: word }) };
		} else {
			return yield* misused(`${word} is beside no agent: an agent actor's config is given once, right after the agent's number`);
		}
	}
	return actors;
});

/** The length typed after `--session-seconds`, or `undefined` when the option was not typed. Whether the app takes it is not checked here. */
const readSessionSeconds = (optionValues: ReadonlyMap<string, string | undefined>) =>
	optionValues.has(SESSION_SECONDS_OPTION) ? requireWholeNumber({ what: SESSION_SECONDS_OPTION, written: optionValues.get(SESSION_SECONDS_OPTION), atLeast: 1 }) : Effect.succeed(undefined);

const readStartWords = Effect.fn(function* (words: ReadonlyArray<string>) {
	const { positionalWords, optionValues } = yield* readTyped({ words, options: [CONFIG_OPTION, SESSION_SECONDS_OPTION, SEED_OPTION, ARTIFACTS_OPTION] });
	const [appDirectory, ...actorWords] = positionalWords;
	if (appDirectory === undefined || actorWords.length === 0) {
		return yield* misused(`give the app's folder, then \`${PERSON_WORD}\` or the number of an agent for each actor`);
	}
	const actors = yield* readActorWords(actorWords);
	const asked: StartAsked = {
		appDirectory,
		config: yield* readAppConfig(optionValues),
		actors,
		rootSeeds: yield* readRootSeeds(optionValues),
		artifactDirectory: yield* requireArtifactDirectory(optionValues),
		sessionSeconds: yield* readSessionSeconds(optionValues),
	};
	return asked;
});

/** The room id typed, as it was typed. Fails, as the command not being understood, when it is not a room id given in full. */
const requireRoomIdWord = (written: string) => (isRoomId(written) ? Effect.succeed(written) : misused(messageOfFailure(new NotARoomId({ written }))));

/** What `tomaton:continue` was asked. */
interface ContinueAsked {
	readonly artifactDirectory: string;
	readonly roomId: string;
	readonly actorIndex: number;
	readonly action: TomatonAction;
}

/** An action: a JSON object, as the tomaton's action always is, whose fit to the tomaton is the tomaton's to say. */
const ActionObject = Schema.Record(Schema.String, Schema.Unknown);

/** The action typed after the actor index, read as JSON and then as an object. */
const readActionWord = (written: string) =>
	readJsonWord({ what: 'the action', written }).pipe(
		Effect.flatMap((action) => Schema.decodeUnknownEffect(ActionObject)(action).pipe(Effect.mapError(() => new Misused({ reason: 'the action is a JSON object' })))),
		Effect.map((action): TomatonAction => action),
	);

const readContinueWords = Effect.fn(function* (words: ReadonlyArray<string>) {
	const { positionalWords, optionValues } = yield* readTyped({ words, options: [ARTIFACTS_OPTION] });
	const [writtenRoomId, writtenIndex, writtenAction, ...more] = positionalWords;
	if (writtenRoomId === undefined || writtenAction === undefined || more.length > 0) {
		return yield* misused('give the room id, the actor index, and the action as JSON');
	}
	const roomId = yield* requireRoomIdWord(writtenRoomId);
	const actorIndex = yield* requireWholeNumber({ what: 'the actor index', written: writtenIndex, atLeast: 0 });
	const action = yield* readActionWord(writtenAction);
	const artifactDirectory = yield* requireArtifactDirectory(optionValues);
	const asked: ContinueAsked = { artifactDirectory, roomId, actorIndex, action };
	return asked;
});

/** What `tomaton:view` was asked; `actorIndex` is `AUDIENCE` for someone not taking part, and `REVEALED` for the revealed views. */
interface ViewAsked {
	readonly artifactDirectory: string;
	readonly roomId: string;
	readonly actorIndex: number;
}

/** The actor index typed for `tomaton:view`: a whole number, `AUDIENCE` for `audience`, or `REVEALED` for `revealed`. */
const readViewedActor = (written: string | undefined) => {
	switch (written) {
		case AUDIENCE_WORD:
			return Effect.succeed(AUDIENCE);
		case REVEALED_WORD:
			return Effect.succeed(REVEALED);
		default:
			return requireWholeNumber({ what: `the actor index (or ${AUDIENCE_WORD}, or ${REVEALED_WORD})`, written, atLeast: 0 });
	}
};

const readViewWords = Effect.fn(function* (words: ReadonlyArray<string>) {
	const { positionalWords, optionValues } = yield* readTyped({ words, options: [ARTIFACTS_OPTION] });
	const [writtenRoomId, writtenActor, ...more] = positionalWords;
	if (writtenRoomId === undefined || writtenActor === undefined || more.length > 0) {
		return yield* misused(`give the room id, and the actor index, ${AUDIENCE_WORD} or ${REVEALED_WORD}`);
	}
	const roomId = yield* requireRoomIdWord(writtenRoomId);
	const actorIndex = yield* readViewedActor(writtenActor);
	const artifactDirectory = yield* requireArtifactDirectory(optionValues);
	const asked: ViewAsked = { artifactDirectory, roomId, actorIndex };
	return asked;
});

/** What `tomaton:record` was asked. */
interface RecordAsked {
	readonly artifactDirectory: string;
	readonly roomId: string;
}

const readRecordWords = Effect.fn(function* (words: ReadonlyArray<string>) {
	const { positionalWords, optionValues } = yield* readTyped({ words, options: [ARTIFACTS_OPTION] });
	const [writtenRoomId, ...more] = positionalWords;
	if (writtenRoomId === undefined || more.length > 0) {
		return yield* misused('give the room id');
	}
	const asked: RecordAsked = { artifactDirectory: yield* requireArtifactDirectory(optionValues), roomId: yield* requireRoomIdWord(writtenRoomId) };
	return asked;
});

/** One line for each action the tomaton applied in what was recorded: its actor, and what was sent. */
const takenLines = ({ recorded, names }: { readonly recorded: SessionRecord; readonly names: ReadonlyArray<string> }): ReadonlyArray<string> =>
	recorded.flatMap((line) => (line.type === 'scene' ? line.actions.map(({ actorIndex, action }) => `applied: actor ${actorIndex} (${names[actorIndex] ?? ''}) ${JSON.stringify(action)}`) : []));

/** What to print about each person the session waits for: who, and their info, what they choose the action from. */
const waitingLines = ({ session, names }: { readonly session: SessionInDatabase; readonly names: ReadonlyArray<string> }) =>
	Effect.gen(function* () {
		const standing = yield* session.service.readSceneStanding();
		const people = standing.actorsYetToSubmit.filter((actorIndex) => !session.agentActorServices.has(actorIndex));
		const awaited = yield* session.service.readLiveSessionsWithoutViews(people);
		return [`scene ${standing.scene}`, ...awaited.flatMap(({ actorIndex, info }) => [`waiting for actor ${actorIndex} (${names[actorIndex] ?? ''})`, `  info: ${JSON.stringify(info)}`])];
	});

/** What to print about where the session stands after the lines recorded: how it ended, that it failed, or the scene and whom it waits for. */
const standingLines = ({ recorded, session, names }: { readonly recorded: SessionRecord; readonly session: SessionInDatabase; readonly names: ReadonlyArray<string> }) => {
	const ending = recorded.find((line) => line.type === 'end' || line.type === 'failed');
	if (ending?.type === 'end') {
		return Effect.succeed([`session over after ${ending.scenes} scenes: result ${ending.result.join(' ')}`]);
	}
	if (ending?.type === 'failed') {
		return Effect.succeed([`session failed in scene ${ending.scene}: over, with no result`]);
	}
	return waitingLines({ session, names });
};

/** Prints the actions applied in the scenes of `sceneReports` and where the session stands after them, then fails with why the session failed, if one of them says it ended so. */
const reportThen = ({ sceneReports, session, names }: { readonly sceneReports: ReadonlyArray<SceneReport>; readonly session: SessionInDatabase; readonly names: ReadonlyArray<string> }) =>
	Effect.gen(function* () {
		const recorded = sceneReports.flatMap((sceneReport) => sceneReport.recorded);
		yield* Console.log([...takenLines({ recorded, names }), ...(yield* standingLines({ recorded, session, names }))].join('\n'));
		const failure = sceneReports.find((sceneReport) => sceneReport.failure !== undefined)?.failure;
		if (failure !== undefined) {
			return yield* new SessionFailed({ failure });
		}
	});

/** Starts a session of a sync app as a new artifact, proceeds it as far as its agents take it, and says where it stands. A length is refused, which it has none of. */
const startSyncAndReport = Effect.fn(function* ({ sessionSeconds, ...asked }: StartAsked) {
	if (sessionSeconds !== undefined) {
		return yield* new SyncSessionHasNoClock();
	}
	const { artifact, session, sceneReports } = yield* startArtifact(asked);
	const names = actorNamesOf(asked.actors);
	yield* Console.log(headlineOf({ names, rootSeeds: asked.rootSeeds, artifact }));
	yield* reportThen({ sceneReports, session, names });
});

/** Does what `tomaton:start` was asked, by the type of the app: of a sync one a session as far as its agents take it, and of an async one a whole session. */
const startAndReport = Effect.fn(function* (asked: StartAsked) {
	const { type } = yield* readAppManifest(asked.appDirectory);
	return yield* type === 'async' ? startAsyncAndReport(asked) : startSyncAndReport(asked);
});

/** The names of the actors of a room's artifact, as the command line gives them; none when it does not say who takes part. */
const namesOfArtifact = (artifact: Artifact) => readArtifactStart(artifact).pipe(Effect.map((start) => (start === undefined ? [] : actorNamesOf(start.actors))));

/** Does what `tomaton:continue` was asked: submits the action in the session of the room's artifact, for the scene the session is at, proceeds it, and says where it stands. */
const continueAndReport = Effect.fn(function* ({ artifactDirectory, roomId, actorIndex, action }: ContinueAsked) {
	const artifact = yield* requireArtifact({ artifactDirectory, roomId });
	if ((yield* readArtifactStart(artifact))?.type === 'async') {
		return yield* new CommandRefused({ message: "an async session takes no action from the command line: it goes on by the clock, and a person takes part in it on the devkit's pages" });
	}
	const session = yield* openArtifactSession({ artifact });
	const { sceneReports } = yield* sendArtifactAction({ session, actorIndex, action });
	yield* reportThen({ sceneReports, session, names: yield* namesOfArtifact(artifact) });
});

/** Does what `tomaton:view` was asked: prints, as JSON, what the actor is shown and may do now, or the revealed views of a session that is over. */
const printLiveSession = Effect.fn(function* ({ artifactDirectory, roomId, actorIndex }: ViewAsked) {
	const artifact = yield* requireArtifact({ artifactDirectory, roomId });
	const start = yield* readArtifactStart(artifact);
	if (start?.type === 'async') {
		return yield* printAsyncSession({ artifact, start, actorIndex });
	}
	const session = yield* openArtifactSession({ artifact });
	yield* Console.log(JSON.stringify(yield* readSessionShownTo({ service: session.service, actorIndex }), null, '\t'));
});

/** Does what `tomaton:record` was asked: prints the room's record so far as JSON Lines, with the `secret` line last once the session is over. */
const printRecord = Effect.fn(function* ({ artifactDirectory, roomId }: RecordAsked) {
	const artifact = yield* requireArtifact({ artifactDirectory, roomId });
	const start = yield* readArtifactStart(artifact);
	if (start?.type === 'async') {
		return yield* printAsyncRecord({ artifact, start });
	}
	const session = yield* openArtifactSession({ artifact });
	const record = yield* session.service.readRecord();
	yield* Effect.sync(() => process.stdout.write(toJsonLines(record)));
});

/** Does what `command` was asked to do, with the `words` typed after it. */
const runCommand = Effect.fn(function* ({ command, words }: { readonly command: SessionCommand; readonly words: ReadonlyArray<string> }) {
	switch (command) {
		case 'start':
			return yield* startAndReport(yield* readStartWords(words));
		case 'continue':
			return yield* continueAndReport(yield* readContinueWords(words));
		case 'view':
			return yield* printLiveSession(yield* readViewWords(words));
		case 'record':
			return yield* printRecord(yield* readRecordWords(words));
	}
});

/** Passes over that the reader of what is printed closed before its end, as `head` does, so that the command still ends quietly. Any other error of `process.stdout` is thrown. */
const passOverClosedReader = (): void => {
	process.stdout.on('error', (error: NodeJS.ErrnoException) => {
		if (error.code !== 'EPIPE') {
			throw error;
		}
	});
};

/** Runs `command` with the `words` typed after it, as the program of that command, and sets the exit code the process ends with. It does not end the process, which would cut off what a pipe has yet to take: the process ends by itself once everything is written. */
export const runSessionCommand = async ({ command, words }: { readonly command: SessionCommand; readonly words: ReadonlyArray<string> }): Promise<void> => {
	const main = runCommand({ command, words }).pipe(
		Effect.as(0),
		Effect.catchTag('Misused', ({ reason }) => Console.error(`${reason}\n${USAGE}`).pipe(Effect.as(2))),
		Effect.catchTag('SessionFailed', ({ failure }) => Console.error(messageOfSessionFailure(failure)).pipe(Effect.as(1))),
		Effect.catchTag('CommandRefused', ({ message }) => Console.error(`refused: ${message}`).pipe(Effect.as(1))),
		Effect.catch((failure) => Console.error(messageOfFailure(failure)).pipe(Effect.as(1))),
	);
	// `npm run` moves to the folder of the package.json; paths are meant from where the command was typed, so the process works from there.
	process.chdir(process.env.INIT_CWD ?? process.cwd());
	passOverClosedReader();
	process.exitCode = await Effect.runPromise(main);
};
