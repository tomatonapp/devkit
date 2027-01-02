/**
 * The devkit: it opens a session among its actors in a database,
 * with an agent actor for each actor that has an agent, and proceeds it, in
 * this process, as far as its agents take it, each call one transaction. It
 * proceeds the session after it is opened and after each action a person
 * submits; whatever else proceeds whole sessions among agents (an app's
 * tests, the series tool) runs it on a database in memory. It is handed an app
 * that was validated, and validates nothing.
 *
 * Given time limits, each call that runs the app's rules or an agent is held to its
 * time in a transaction that may pause, and rolled back once the time has
 * passed: a start past its time keeps nothing, and a scene or an agent's action
 * past its own ends the session in failure, in a transaction of its own. Given
 * none, it waits as long as a call takes, which the session service's limit of
 * states bounds.
 */
import {
	inTransaction,
	liveSessionOfFinishedRecord,
	REVEALED,
	type SessionApp,
	type SessionDatabase,
	type SessionFailure,
	SyncSessionService,
	sessionFailureOfAgent,
	AgentActorService,
	type Config,
	type ActorState,
	type Seeds,
	type SceneReport,
} from '@tomatonapp/session-service';
import { Data, Effect, Exit, References } from 'effect';

/** How long a scene may take, which the start of a session is held to too, and an agent's question, in milliseconds. */
export interface TimeLimits {
	readonly millisecondsForScene: number;
	readonly millisecondsForAgentQuestion: number;
}

/** A session kept in a database: its service, the service of each actor that has an agent, by actor index, and the time limits it is held to, if any. Each service holds what it read for as long as it is held. */
export interface SessionInDatabase {
	readonly database: SessionDatabase;
	readonly service: SyncSessionService;
	readonly agentActorServices: ReadonlyMap<number, AgentActorService>;
	readonly timeLimits?: TimeLimits | undefined;
}

/** What an actor's agent is, as the JSON of its files, and what was chosen for that actor. */
export interface AgentOfActor {
	/** Its `agent.json`. */
	readonly agent: unknown;
	/** Its `init.json`. */
	readonly init: unknown;
	/** Its `initial-context.json`. */
	readonly initialContext: unknown;
	/** The actor's config, `{}` for an agent with nothing to choose. Two actors of one agent may have different ones. */
	readonly config: Config;
}

/** The start of a session was stopped once it had taken `milliseconds`, the time a scene may take, and nothing was kept. */
export class StartTookTooLong extends Data.TaggedError('StartTookTooLong')<{ readonly milliseconds: number }> {}

/** What a session is opened with. The app, its agents and each config were validated, and the caller holds the number of actors to what the app's manifest takes. */
export interface SessionOpenedInDatabase {
	readonly database: SessionDatabase;
	readonly app: SessionApp;
	/** The config of the app, `{}` for one with nothing to choose. */
	readonly config: Config;
	/** The agent of each actor, in actor order: `undefined` for an actor without one. */
	readonly agents: ReadonlyArray<AgentOfActor | undefined>;
	readonly seeds: Seeds;
	readonly listeners?: ReadonlyArray<number>;
	readonly timeLimits?: TimeLimits | undefined;
}

/** A scene was stopped once it took the time a scene may take, keeping nothing. */
class SceneTookTooLong extends Data.TaggedError('SceneTookTooLong') {}

/** An agent's action was stopped once it took the time an agent's question may take, keeping nothing. */
class AgentTookTooLong extends Data.TaggedError('AgentTookTooLong')<{ readonly actorIndex: number; readonly milliseconds: number }> {}

/** How many operations a call held to a time runs between two pauses, at which the time is heard: often enough to stop the call near its time, seldom enough to cost little. */
const OPERATIONS_BETWEEN_PAUSES = 256;

/** `milliseconds` as a number of seconds, in words: "1 second", "3 seconds". */
export const secondsInWordsOf = (milliseconds: number): string => {
	const seconds = milliseconds / 1_000;
	return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
};

/** `effect` held to `milliseconds`: it pauses every few operations, so that the time is heard, and once the time has passed it is stopped at a pause and fails with `tookTooLong`. One expression is never cut short. */
export const withinTime = <Value, Failure, TookTooLong>({
	effect,
	milliseconds,
	tookTooLong,
}: {
	readonly effect: Effect.Effect<Value, Failure>;
	readonly milliseconds: number;
	readonly tookTooLong: TookTooLong;
}): Effect.Effect<Value, Failure | TookTooLong> =>
	effect.pipe(
		Effect.timeoutOrElse({ duration: milliseconds, orElse: () => Effect.fail(tookTooLong) }),
		Effect.provideService(References.MaxOpsBeforeYield, OPERATIONS_BETWEEN_PAUSES),
	);

/**
 * `effect`, a call of the session service with whatever the devkit writes
 * beside it, run in one transaction of `database` that may pause, so that it
 * is held to `milliseconds`: committed when it succeeds in time, and rolled
 * back when it fails, dies or is interrupted, or once the time has passed,
 * when it fails with `tookTooLong`. Nothing else may use `database` until it
 * has ended, which the server's line of a room's calls sees to.
 */
const inTransactionWithinTime = <Value, Failure, TookTooLong>({
	database,
	effect,
	milliseconds,
	tookTooLong,
}: {
	readonly database: SessionDatabase;
	readonly effect: Effect.Effect<Value, Failure>;
	readonly milliseconds: number;
	readonly tookTooLong: TookTooLong;
}): Effect.Effect<Value, Failure | TookTooLong> =>
	Effect.acquireUseRelease(
		Effect.sync(() => database.run('BEGIN')),
		() => withinTime({ effect, milliseconds, tookTooLong }),
		(_, exit) => Effect.sync(() => database.run(Exit.isSuccess(exit) ? 'COMMIT' : 'ROLLBACK')),
	);

/** Opens the agent actor of each actor that has an agent, with that actor's seed. */
const openAgentActors = ({ database, agents, seeds }: { readonly database: SessionDatabase; readonly agents: ReadonlyArray<AgentOfActor | undefined>; readonly seeds: Seeds }) =>
	Effect.gen(function* () {
		const agentActorServices = new Map<number, AgentActorService>();
		for (const [actorIndex, agentOfActor] of agents.entries()) {
			if (agentOfActor !== undefined) {
				agentActorServices.set(actorIndex, yield* AgentActorService.open({ database, actorIndex, actorCount: agents.length, ...agentOfActor, seed: seeds.actorSeeds[actorIndex] ?? [] }));
			}
		}
		return agentActorServices;
	});

/**
 * Opens a session in `database`, whose tables are made, among as many actors
 * as `agents` has places, and the agent actor of each that has an agent, with
 * that actor's seed, in one transaction, held to the time a scene may take when
 * `timeLimits` are given. Gives the session, holding `timeLimits`, and the
 * scene report of the start; keeps nothing when the session cannot be opened,
 * as when the rules fail at its start, an agent's `init.json` fails
 * (`ActorFailed`), or the start took too long (`StartTookTooLong`).
 */
export const openSessionInDatabase = ({ database, app, config, agents, seeds, listeners = [], timeLimits }: SessionOpenedInDatabase) => {
	const opened = Effect.gen(function* () {
		const { service, sceneReport } = yield* SyncSessionService.open({ database, app, config, actorCount: agents.length, seeds, listeners });
		const agentActorServices = yield* openAgentActors({ database, agents, seeds });
		const session: SessionInDatabase = { database, service, agentActorServices, timeLimits };
		return { session, sceneReport };
	});
	if (timeLimits === undefined) {
		return inTransaction({ database, effect: opened });
	}
	const milliseconds = timeLimits.millisecondsForScene;
	return inTransactionWithinTime({ database, effect: opened, milliseconds, tookTooLong: new StartTookTooLong({ milliseconds }) });
};

/** The agent actor of each actor of the session `service` holds that `database` keeps one for, resumed. */
const resumeAgentActors = ({ database, service }: { readonly database: SessionDatabase; readonly service: SyncSessionService }) =>
	Effect.gen(function* () {
		const agentActorServices = new Map<number, AgentActorService>();
		// Each actor of the session has a seed, a person too.
		for (const actorIndex of (yield* service.readSeeds()).actorSeeds.keys()) {
			if (yield* AgentActorService.canResume({ database, actorIndex })) {
				agentActorServices.set(actorIndex, yield* AgentActorService.resume({ database, actorIndex }));
			}
		}
		return agentActorServices;
	});

/** The session kept in `database`, its service and the service of each agent actor it keeps, resumed from it, holding `timeLimits`, if any. */
export const resumeSessionInDatabase = ({ database, timeLimits }: { readonly database: SessionDatabase; readonly timeLimits?: TimeLimits | undefined }) =>
	Effect.gen(function* () {
		const service = yield* SyncSessionService.resume(database);
		const session: SessionInDatabase = { database, service, agentActorServices: yield* resumeAgentActors({ database, service }), timeLimits };
		return session;
	});

/**
 * The session as the actor at `actorIndex`, or the audience, is shown it now,
 * with every view so far; for `REVEALED`, the revealed views, once the session
 * is over. While it goes on the session service refuses them, and so it does
 * once it is over where the session has none.
 */
export const readSessionShownTo = ({ service, actorIndex }: Pick<SessionInDatabase, 'service'> & { readonly actorIndex: number }) =>
	Effect.gen(function* () {
		if (actorIndex === REVEALED && (yield* service.isOver())) {
			return yield* liveSessionOfFinishedRecord({ record: yield* service.readRecord(), actorIndex });
		}
		return yield* service.readLiveSession(actorIndex);
	});

/** The failure a session ends in when the agent of `actorIndex` did not choose its action within `milliseconds`. Naming no state, it has no path. */
const agentTookTooLongOf = ({ actorIndex, milliseconds }: { readonly actorIndex: number; readonly milliseconds: number }): SessionFailure => ({
	type: 'actor',
	actorIndex,
	path: '',
	message: `the agent did not choose its action within ${secondsInWordsOf(milliseconds)}`,
});

/** The failure a session ends in when a scene took more than `milliseconds`. Naming no state, it has no path. */
const sceneTookTooLongOf = (milliseconds: number): SessionFailure => ({ type: 'tomaton', path: '', message: `the scene took more than ${secondsInWordsOf(milliseconds)}` });

/**
 * Has the agent actor of `state` choose its action for `scene` and submits it,
 * in one transaction, held to `milliseconds` when given. Gives nothing once it
 * is submitted, or the failure the session ends in when the agent's rules
 * failed, what it chose is no action of the tomaton, or the time passed first,
 * keeping nothing of the call.
 */
const submitAgentAction = ({
	database,
	service,
	agentActorService,
	scene,
	state,
	milliseconds,
}: Pick<SessionInDatabase, 'database' | 'service'> & {
	readonly agentActorService: AgentActorService;
	readonly scene: number;
	readonly state: ActorState;
	readonly milliseconds: number | undefined;
}) => {
	const submitted = agentActorService.chooseAction({ scene, state }).pipe(
		Effect.flatMap((actorAction) => service.submitAgentAction({ ...actorAction, scene })),
		Effect.as(undefined),
	);
	const inItsTransaction =
		milliseconds === undefined
			? inTransaction({ database, effect: submitted })
			: inTransactionWithinTime({ database, effect: submitted, milliseconds, tookTooLong: new AgentTookTooLong({ actorIndex: state.actorIndex, milliseconds }) });
	// Caught outside the transaction, which the failure has then rolled back: an agent that failed keeps nothing of the call.
	return inItsTransaction.pipe(
		Effect.catchTags({
			ActorFailed: (failure) => Effect.succeed(sessionFailureOfAgent(failure)),
			AgentTookTooLong: (tookTooLong) => Effect.succeed(agentTookTooLongOf(tookTooLong)),
		}),
	);
};

/** Has the agent actor of `state` choose its action for `scene` and submits it, in one transaction; an agent that cannot, or not in time, ends the session in failure, in a transaction of its own. Gives the scene report of that end, if there was one. */
const chooseAgentAction = ({
	database,
	service,
	agentActorService,
	scene,
	state,
	listeners,
	milliseconds,
}: Pick<SessionInDatabase, 'database' | 'service'> & {
	readonly agentActorService: AgentActorService;
	readonly scene: number;
	readonly state: ActorState;
	readonly listeners: ReadonlyArray<number>;
	readonly milliseconds: number | undefined;
}) =>
	Effect.gen(function* () {
		const failure = yield* submitAgentAction({ database, service, agentActorService, scene, state, milliseconds });
		return failure === undefined ? undefined : yield* inTransaction({ database, effect: service.endSessionInFailure({ failure, listeners }) });
	});

/** Has each agent actor the scene waits for choose its action, in actor order, and submits it. Gives the scene report of the session ended in failure, if an agent ended it so. */
const chooseAgentActions = ({ database, service, agentActorServices, timeLimits, scene, listeners }: SessionInDatabase & { readonly scene: number; readonly listeners: ReadonlyArray<number> }) =>
	Effect.gen(function* () {
		for (const state of yield* service.readActorStatesYetToSubmit()) {
			const agentActorService = agentActorServices.get(state.actorIndex);
			const ended =
				agentActorService === undefined
					? undefined
					: yield* chooseAgentAction({ database, service, agentActorService, scene, state, listeners, milliseconds: timeLimits?.millisecondsForAgentQuestion });
			if (ended !== undefined) {
				return ended;
			}
		}
		return undefined;
	});

/** Performs the scene that is ready, in one transaction, held to `milliseconds` when given; once they have passed, nothing of it is kept, and the session ends in failure, in a transaction of its own. Gives the scene report of what was kept. */
const performScene = ({ database, service, listeners, milliseconds }: Pick<SessionInDatabase, 'database' | 'service'> & { readonly listeners: ReadonlyArray<number>; readonly milliseconds: number | undefined }) => {
	const performed = service.performScene({ listeners });
	if (milliseconds === undefined) {
		return inTransaction({ database, effect: performed });
	}
	return inTransactionWithinTime({ database, effect: performed, milliseconds, tookTooLong: new SceneTookTooLong() }).pipe(
		Effect.catchTag('SceneTookTooLong', () => inTransaction({ database, effect: service.endSessionInFailure({ failure: sceneTookTooLongOf(milliseconds), listeners }) })),
	);
};

/**
 * Proceeds the session: has each agent actor the scene waits for choose its
 * action and submits it, and performs the scene once every active actor has
 * submitted, until the scene waits for actors without an agent alone or the
 * session is over, each held to the session's time limits, if any. Gives the
 * scene report of each call that performed a scene or ended the session, in order,
 * with the live session of each of `listeners` in each.
 */
export const proceedSession = ({ listeners = [], ...session }: SessionInDatabase & { readonly listeners?: ReadonlyArray<number> }) =>
	Effect.gen(function* () {
		const { database, service, agentActorServices, timeLimits } = session;
		const sceneReports: Array<SceneReport> = [];
		for (;;) {
			const standing = yield* service.readSceneStanding();
			if (standing.isSceneReady) {
				sceneReports.push(yield* performScene({ database, service, listeners, milliseconds: timeLimits?.millisecondsForScene }));
				continue;
			}
			if (standing.isOver || !standing.actorsYetToSubmit.some((actorIndex) => agentActorServices.has(actorIndex))) {
				return sceneReports;
			}
			const ended = yield* chooseAgentActions({ ...session, scene: standing.scene, listeners });
			if (ended !== undefined) {
				sceneReports.push(ended);
				return sceneReports;
			}
		}
	});
