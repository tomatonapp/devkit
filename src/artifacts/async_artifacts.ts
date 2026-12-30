/**
 * What is an async room's alone among the artifacts (`artifacts.ts`): starting
 * one, whose session has a length and a countdown, opening its session again,
 * and keeping which of its agents are frozen, which `room.sqlite` does not
 * say.
 */
import { resolve } from 'node:path';
import { SECOND_MILLISECONDS } from '@tomatonapp/session-service';
import { Effect } from 'effect';
import { type AsyncTimeLimits, openAsyncSessionInDatabase, resumeAsyncSessionInDatabase } from '../async_session_in_database.ts';
import { type Artifact, type ArtifactToStart, type AsyncArtifactStart, type FrozenAgent, openArtifactDatabase, prepareArtifact, writeArtifactStart, writeStartedArtifact } from './artifacts.ts';
import { checkSessionSeconds, readAppManifest, SyncSessionHasNoClock } from './session_files.ts';

/** The checked manifest of the async app in `appDirectory`. Refuses a sync app. */
const requireAsyncManifest = Effect.fn(function* (appDirectory: string) {
	const manifest = yield* readAppManifest(appDirectory);
	return manifest.type === 'async' ? manifest : yield* new SyncSessionHasNoClock();
});

/**
 * Opens a session of an async app and keeps it as a new artifact, as
 * `startArtifact` does a sync app's, for `sessionSeconds`, the longest the
 * app's manifest takes when none is given, and performs no tick of it.
 * `countdownSeconds` is kept, for whoever runs the clock. Gives the artifact,
 * what its `artifact.json` says, and its session, held to `timeLimits` when
 * they are given. Nothing is kept when the app or the length is refused, or
 * the session cannot be started, or not in time.
 */
export const startAsyncArtifact = Effect.fn('startAsyncArtifact')(function* ({
	sessionSeconds: givenSessionSeconds,
	countdownSeconds,
	timeLimits,
	...toStart
}: ArtifactToStart & {
	readonly sessionSeconds?: number | undefined;
	readonly countdownSeconds: number;
	readonly timeLimits?: AsyncTimeLimits | undefined;
}) {
	const manifest = yield* requireAsyncManifest(toStart.appDirectory);
	const sessionSeconds = givenSessionSeconds ?? manifest.sessionSeconds.max;
	yield* checkSessionSeconds({ sessionSeconds, manifest });
	const { artifact, sessionFiles, seeds } = yield* prepareArtifact(toStart);
	const start: AsyncArtifactStart = { type: 'async', appDirectory: resolve(toStart.appDirectory), actors: toStart.actors, sessionSeconds, countdownSeconds, frozenAgents: [] };
	const { session } = yield* writeStartedArtifact({
		artifact,
		start,
		openSession: (database) => openAsyncSessionInDatabase({ database, ...sessionFiles, seeds, sessionMilliseconds: sessionSeconds * SECOND_MILLISECONDS, timeLimits }),
	});
	return { artifact, start, session };
});

/** The session an async room's artifact keeps, from the last second kept, held to `timeLimits` when they are given; the agents `start` says are frozen are still so. */
export const openAsyncArtifactSession = ({ artifact, start, timeLimits }: { readonly artifact: Artifact; readonly start: AsyncArtifactStart; readonly timeLimits?: AsyncTimeLimits | undefined }) =>
	openArtifactDatabase(artifact).pipe(
		Effect.flatMap((database) => resumeAsyncSessionInDatabase({ database, frozenActorIndices: start.frozenAgents.map(({ actorIndex }) => actorIndex), timeLimits })),
	);

/** Adds `frozenAgents` to those `start`, what the artifact says, has, and writes and gives what it says after. */
export const keepFrozenAgents = ({ artifact, start, frozenAgents }: { readonly artifact: Artifact; readonly start: AsyncArtifactStart; readonly frozenAgents: ReadonlyArray<FrozenAgent> }) => {
	const after: AsyncArtifactStart = { ...start, frozenAgents: [...start.frozenAgents, ...frozenAgents.map(({ actorIndex, path, message }) => ({ actorIndex, path, message }))] };
	return writeArtifactStart({ artifact, start: after }).pipe(Effect.as(after));
};
