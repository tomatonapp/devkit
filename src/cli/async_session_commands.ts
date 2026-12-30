/**
 * What `tomaton:start`, `tomaton:view` and `tomaton:record` do for an async
 * app or room. A session is proceeded to its end at once among agents, with no
 * clock, no countdown and no time limits: nobody at a command line can send
 * an action every tick, so a person takes part on the devkit's pages alone.
 */
import { AUDIENCE, type AsyncSessionService, REVEALED, SECOND_MILLISECONDS, TICK_MILLISECONDS } from '@tomatonapp/session-service';
import { Console, Effect } from 'effect';
import { actorNamesOf, type Artifact, type AsyncArtifactStart, type GivenActor, messageOfSessionFailure } from '../artifacts/artifacts.ts';
import { keepFrozenAgents, openAsyncArtifactSession, startAsyncArtifact } from '../artifacts/async_artifacts.ts';
import { type AsyncSessionEnded, proceedAsyncSession, readAsyncSessionShownTo } from '../async_session_in_database.ts';
import { CommandRefused, headlineOf, SessionFailed, type StartAsked } from './session_words.ts';

/** Refuses a person among `actors`. */
const checkAgentsOnly = (actors: ReadonlyArray<GivenActor>): Effect.Effect<void, CommandRefused> =>
	actors.every(({ type }) => type === 'agent')
		? Effect.void
		: Effect.fail(new CommandRefused({ message: "a person takes part in a session of an async app on the devkit's pages (`npm run devkit`), not from the command line: give the number of an agent for each actor" }));

/** What to print about how a session ended: each agent that was frozen in it, then how long it went on, with its result if it did not fail. */
const endingLines = ({ elapsedMilliseconds, result, agentFailures }: AsyncSessionEnded): ReadonlyArray<string> => {
	const ticks = elapsedMilliseconds / TICK_MILLISECONDS;
	return [
		...agentFailures.map((failure) => `${messageOfSessionFailure(failure)}: it was frozen`),
		result === undefined ? `session failed after ${ticks} ticks: over, with no result` : `session over after ${ticks} ticks: result ${result.join(' ')}`,
	];
};

/** Opens a session of an async app as a new artifact, proceeds it to its end among its agents, keeps which were frozen, and says how it ended; fails with why the session failed, if it did. */
export const startAsyncAndReport = Effect.fn(function* ({ actors, rootSeeds, ...asked }: StartAsked) {
	yield* checkAgentsOnly(actors);
	const { artifact, start, session } = yield* startAsyncArtifact({ ...asked, actors, rootSeeds, countdownSeconds: 0 });
	yield* Console.log(headlineOf({ names: actorNamesOf(actors), rootSeeds, artifact }));
	const ended = yield* proceedAsyncSession(session);
	yield* keepFrozenAgents({ artifact, start, frozenAgents: ended.agentFailures });
	yield* Console.log(endingLines(ended).join('\n'));
	if (ended.failure !== undefined) {
		return yield* new SessionFailed({ failure: ended.failure });
	}
});

/** Prints, as JSON, an async room's session as `actorIndex`, the audience or the revealed view shows it now: its time, its length, the view, and the result once it is over. */
export const printAsyncSession = Effect.fn(function* ({ artifact, start, actorIndex }: { readonly artifact: Artifact; readonly start: AsyncArtifactStart; readonly actorIndex: number }) {
	const { service } = yield* openAsyncArtifactSession({ artifact, start });
	yield* Console.log(JSON.stringify(yield* readAsyncSessionShownTo({ service, actorIndex }), null, '\t'));
});

/** One line of an async room's record: how the session was opened; a view as `viewer` was shown it, an actor by its index, the audience as -1 and the revealed view as -2; how the session ended; and, last, its seeds. */
type AsyncRecordLine = { readonly type: 'start' | 'view' | 'end' | 'failed' | 'secret' } & Readonly<Record<string, unknown>>;

/** A line for each kept view of `viewer`, in order; none where it may not be shown one, as the revealed view while the session goes on. */
const viewLinesOf = ({ service, viewer, secondCount }: { readonly service: AsyncSessionService; readonly viewer: number; readonly secondCount: number }) =>
	service.readSeconds({ viewer, from: 0, count: secondCount }).pipe(
		Effect.map((seconds) => seconds.flatMap(({ lines }) => lines.map(({ elapsedMilliseconds, view }): AsyncRecordLine => ({ type: 'view', viewer, elapsedMilliseconds, view })))),
		Effect.catchTag('ViewerRefused', () => Effect.succeed<ReadonlyArray<AsyncRecordLine>>([])),
	);

/** The last lines of the record of a session that is over: its result or why it failed, then its seeds. None while it goes on. */
const lastLinesOf = Effect.fn(function* (service: AsyncSessionService) {
	const { isOver, elapsedMilliseconds, result } = yield* service.readStanding();
	if (!isOver) {
		return [];
	}
	const failure = yield* service.readFailure();
	const ending: AsyncRecordLine = failure === undefined ? { type: 'end', elapsedMilliseconds, result } : { type: 'failed', elapsedMilliseconds, failure };
	const secret: AsyncRecordLine = { type: 'secret', ...(yield* service.readSeeds()) };
	return [ending, secret];
});

/** Prints an async room's record so far as JSON Lines: how many actors it has and how long it lasts, each kept view of each viewer, and, once it is over, how it ended and its seeds. */
export const printAsyncRecord = Effect.fn(function* ({ artifact, start }: { readonly artifact: Artifact; readonly start: AsyncArtifactStart }) {
	const { service, actorCount } = yield* openAsyncArtifactSession({ artifact, start });
	const { sessionMilliseconds } = yield* service.readStanding();
	const viewers = [...Array.from({ length: actorCount }, (_, actorIndex) => actorIndex), AUDIENCE, REVEALED];
	const secondCount = Math.ceil(sessionMilliseconds / SECOND_MILLISECONDS) + 1;
	const viewLines = yield* Effect.forEach(viewers, (viewer) => viewLinesOf({ service, viewer, secondCount }));
	const lines: ReadonlyArray<AsyncRecordLine> = [{ type: 'start', actorCount, sessionMilliseconds }, ...viewLines.flat(), ...(yield* lastLinesOf(service))];
	yield* Effect.sync(() => process.stdout.write(lines.map((line) => `${JSON.stringify(line)}\n`).join('')));
});
