/**
 * What of an app a session is opened with: the JSON of the files of its
 * `schema/`, read from the app's folder. Whoever keeps the session validates
 * nothing, so the app's rules are validated here, each time they are read. The
 * rest of the app is not looked at, so an app whose words or frontend are not
 * made yet can be run.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SessionApp } from '@tomatonapp/session-service';
import { agentFilesOf, type AppFiles, INIT_FILE, INITIAL_CONTEXT_FILE, MAIN_FILE, type Manifest, MANIFEST_FILE, readManifest, validateAppSchema } from '@tomatonapp/tomaton-app';
import { readFolderOfApp, UnreadableDirectory } from '@tomatonapp/tomaton-app/directory';
import { Data, Effect } from 'effect';
import type { AgentOfActor } from '../session_in_database.ts';

/** The folder of an app that holds its rules and its agents. */
const SCHEMA_FOLDER = 'schema';

/** The app does not take that many actors. */
export class ActorCountRefused extends Data.TaggedError('ActorCountRefused')<{ readonly actorCount: number; readonly fewest: number; readonly most: number }> {}

/** The app's sessions do not last that long: `sessionSeconds` is no whole number from `shortest` to `longest`. */
export class SessionSecondsRefused extends Data.TaggedError('SessionSecondsRefused')<{ readonly sessionSeconds: number; readonly shortest: number; readonly longest: number }> {}

/** A session of a sync app was given a length or a countdown, and it has neither: it goes scene by scene. */
export class SyncSessionHasNoClock extends Data.TaggedError('SyncSessionHasNoClock') {}

/** The app has no agent of the id: its agents are numbered from 0, and an agent's id is its number. */
export class NoSuchAgent extends Data.TaggedError('NoSuchAgent')<{ readonly id: string; readonly agentCount: number }> {}

/** The manifest of an async app. */
export type AsyncManifest = Extract<Manifest, { readonly type: 'async' }>;

/** What a session is opened with: the app, and the agent of each actor in actor order, `undefined` for a person. */
export interface SessionFiles {
	readonly app: SessionApp;
	readonly agents: ReadonlyArray<AgentOfActor | undefined>;
}

/** Whether `id` is written as the number of an agent is: a whole number from 0, in digits. */
export const isAgentNumberWritten = (id: string): boolean => /^(0|[1-9][0-9]*)$/u.test(id);

/** Refuses a folder that is not there. */
const checkFolder = (appDirectory: string): Effect.Effect<void, UnreadableDirectory> =>
	Effect.suspend(() => (existsSync(appDirectory) ? Effect.void : Effect.fail(new UnreadableDirectory({ path: appDirectory, message: 'there is no such folder' }))));

/** The app's `manifest.json`, by its path in the app, and nothing when there is none, which is the validation's to say. */
const readManifestFile = (appDirectory: string): Effect.Effect<AppFiles, UnreadableDirectory> => {
	const file = join(appDirectory, MANIFEST_FILE);
	return Effect.try({
		try: () => new Map(existsSync(file) ? [[MANIFEST_FILE, new Uint8Array(readFileSync(file))] as const] : []),
		catch: (error) => new UnreadableDirectory({ path: file, message: error instanceof Error ? error.message : String(error) }),
	});
};

/** The checked `manifest.json` of the app in `appDirectory`, which says whether the app is a sync one or an async one. Fails when there is no such folder, and when the manifest is missing or has a mistake. */
export const readAppManifest = Effect.fn('readAppManifest')(function* (appDirectory: string) {
	yield* checkFolder(appDirectory);
	return yield* readManifest(yield* readManifestFile(appDirectory));
});

/** The `manifest.json` and the `schema/` of the app in `appDirectory`. Fails when there is no such folder. */
const readRulesFiles = Effect.fn(function* (appDirectory: string): Effect.fn.Return<AppFiles, UnreadableDirectory> {
	yield* checkFolder(appDirectory);
	const manifest = yield* readManifestFile(appDirectory);
	return new Map([...manifest, ...(yield* readFolderOfApp({ directory: appDirectory, folder: SCHEMA_FOLDER }))]);
});

/** The JSON of `file`, one the validation found there and could read. */
const jsonOf = ({ files, file }: { readonly files: AppFiles; readonly file: string }): unknown => JSON.parse(new TextDecoder().decode(files.get(file)));

/** Refuses a number of actors outside what the manifest says the app takes. */
const checkActorCount = ({ actorCount, manifest: { actors } }: { readonly actorCount: number; readonly manifest: Manifest }): Effect.Effect<void, ActorCountRefused> =>
	actorCount >= actors.min && actorCount <= actors.max ? Effect.void : Effect.fail(new ActorCountRefused({ actorCount, fewest: actors.min, most: actors.max }));

/** Refuses a session's length that is no whole number of seconds from the manifest's `min` to its `max`. */
export const checkSessionSeconds = ({ sessionSeconds, manifest: { sessionSeconds: allowed } }: { readonly sessionSeconds: number; readonly manifest: AsyncManifest }): Effect.Effect<void, SessionSecondsRefused> =>
	Number.isInteger(sessionSeconds) && sessionSeconds >= allowed.min && sessionSeconds <= allowed.max
		? Effect.void
		: Effect.fail(new SessionSecondsRefused({ sessionSeconds, shortest: allowed.min, longest: allowed.max }));

/** The agent of the app whose number `id` is. Fails when the app has no such agent. */
const requireAgent = ({ files, id, manifest: { agentCount } }: { readonly files: AppFiles; readonly id: string; readonly manifest: Manifest }): Effect.Effect<AgentOfActor, NoSuchAgent> => {
	if (!isAgentNumberWritten(id) || Number(id) >= agentCount) {
		return Effect.fail(new NoSuchAgent({ id, agentCount }));
	}
	const { agent, initialContext } = agentFilesOf(Number(id));
	return Effect.succeed({ agent: jsonOf({ files, file: agent }), initialContext: jsonOf({ files, file: initialContext }) });
};

/**
 * What a session of the app in `appDirectory` is opened with, among actors
 * whose agents are `agentIds`, in actor order, `undefined` for a person. Fails
 * when the app's rules are not valid (`InvalidApp`), and when it does not take
 * so many actors or has no such agent.
 */
export const readSessionFiles = Effect.fn('readSessionFiles')(function* ({ appDirectory, agentIds }: { readonly appDirectory: string; readonly agentIds: ReadonlyArray<string | undefined> }) {
	const files = yield* readRulesFiles(appDirectory);
	yield* validateAppSchema(files);
	const manifest = yield* readManifest(files);
	yield* checkActorCount({ actorCount: agentIds.length, manifest });
	const agents = yield* Effect.forEach(agentIds, (id) => (id === undefined ? Effect.succeed(undefined) : requireAgent({ files, id, manifest })));
	const app: SessionApp = { main: jsonOf({ files, file: MAIN_FILE }), init: jsonOf({ files, file: INIT_FILE }), initialContext: jsonOf({ files, file: INITIAL_CONTEXT_FILE }) };
	const read: SessionFiles = { app, agents };
	return read;
});
