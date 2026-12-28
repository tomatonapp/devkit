/**
 * The devkit: it opens a session among its actors in a database,
 * with an agent actor for each actor that has an agent, and proceeds it, in
 * this process, as far as its agents take it, each call one transaction. It
 * proceeds the session after it is opened and after each action a person
 * submits; whatever else proceeds whole sessions among agents outside
 * `@tomatonapp/tomaton-v1` (an app's tests, the series tool) runs it on a database
 * in memory.
 *
 * Given time limits, each call that runs the tomaton or an agent is held to its
 * time in a transaction that may pause, and rolled back once the time has
 * passed: a start past its time keeps nothing, and a scene or an agent's action
 * past its own ends the session in failure, in a transaction of its own. Given
 * none, it waits as long as an advance takes, which `MAX_TRANSITIONS_TAKEN`
 * bounds.
 */
import {
	inTransaction,
	type InvalidReason,
	type SessionDatabase,
	type SessionFailure,
	SessionService,
	sessionFailureOfAgent,
	AgentActorService,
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
	readonly service: SessionService;
	readonly agentActorServices: ReadonlyMap<number, AgentActorService>;
	readonly timeLimits?: TimeLimits | undefined;
}

/** The agent of an actor is not a valid agent of the tomaton: the actor's index, and why. */
export class InvalidAgentOfActor extends Data.TaggedError('InvalidAgentOfActor')<{ readonly actorIndex: number; readonly reasons: ReadonlyArray<InvalidReason> }> {}

/** The start of a session was stopped once it had taken `milliseconds`, the time a scene may take, and nothing was kept. */
export class StartTookTooLong extends Data.TaggedError('StartTookTooLong')<{ readonly milliseconds: number }> {}

/** What a session is opened with: the tomaton's JSON, the JSON of each actor's agent in actor order (none for an actor without one), every seed, who is told of the start, and the time limits it is held to, if any. */
export interface SessionOpenedInDatabase {
	readonly database: SessionDatabase;
	readonly tomatonInput: unknown;
	readonly agentInputs: ReadonlyArray<unknown>;
	readonly seeds: Seeds;
	readonly listeners?: ReadonlyArray<number>;
	readonly timeLimits?: TimeLimits | undefined;
}

/** A scene was stopped once it took the time a scene may take, keeping nothing. */
class SceneTookTooLong extends Data.TaggedError('SceneTookTooLong') {}

/** An agent's action was stopped once it took the time an agent's question may take, keeping nothing. */
class AgentTookTooLong extends Data.TaggedError('AgentTookTooLong') {}

/** How many operations a call held to a time runs between two pauses, at which the time is heard: often enough to stop the call near its time, seldom enough to cost little. */
const OPERATIONS_BETWEEN_PAUSES = 256;

/** `milliseconds` as a number of seconds, in words: "1 second", "3 seconds". */
export const secondsInWordsOf = (milliseconds: number): string => {
	const seconds = milliseconds / 1_000;
	return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
};

/**
 * `effect`, a call of the session service with whatever the devkit writes
 * beside it, run in one transaction of `database` that may pause, so that it
 * is held to `milliseconds`: committed when it succeeds in time, and rolled
 * back when it fails, dies or is interrupted, or once the time has passed,
 * when it fails with `tookTooLong`. It pauses every few operations, so that
 * the time is heard; one expression is never cut short. Nothing else may use
 * `database` until it has ended, which the server's line of a room's calls
 * sees to.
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
		() =>
			effect.pipe(
				Effect.timeoutOrElse({ duration: milliseconds, orElse: () => Effect.fail(tookTooLong) }),
				Effect.provideService(References.MaxOpsBeforeYield, OPERATIONS_BETWEEN_PAUSES),
			),
		(_, exit) => Effect.sync(() => database.run(Exit.isSuccess(exit) ? 'COMMIT' : 'ROLLBACK')),
	);

/** Opens the agent actor of each actor that has an agent, for the session `service` holds. */
const openAgentActors = ({ database, service, agentInputs, seeds }: { readonly database: SessionDatabase; readonly service: SessionService; readonly agentInputs: ReadonlyArray<unknown>; readonly seeds: Seeds }) =>
	Effect.gen(function* () {
		const agentActorServices = new Map<number, AgentActorService>();
		for (const [actorIndex, agentInput] of agentInputs.entries()) {
			if (agentInput !== undefined) {
				const seed = seeds.actorSeeds[actorIndex] ?? [];
				const agentActorService = yield* AgentActorService.open({ database, tomaton: service.tomaton, actorIndex, agentInput, seed }).pipe(
					Effect.catchTag('InvalidAgent', ({ reasons }) => Effect.fail(new InvalidAgentOfActor({ actorIndex, reasons }))),
				);
				agentActorServices.set(actorIndex, agentActorService);
			}
		}
		return agentActorServices;
	});

/**
 * Opens a session in `database`, whose tables are made, among as many actors
 * as `agentInputs` has, and the agent actor of each that has an agent, with
 * that actor's seed, in one transaction, held to the time a scene may take when
 * `timeLimits` are given. Gives the session, holding `timeLimits`, and the
 * scene report of the start; keeps nothing when the session cannot be opened, an
 * actor's agent is not one of the tomaton (`InvalidAgentOfActor`), or the start
 * took too long (`StartTookTooLong`).
 */
export const openSessionInDatabase = ({ database, tomatonInput, agentInputs, seeds, listeners = [], timeLimits }: SessionOpenedInDatabase) => {
	const opened = Effect.gen(function* () {
		const { service, sceneReport } = yield* SessionService.open({ database, tomatonInput, actorCount: agentInputs.length, seeds, listeners });
		const agentActorServices = yield* openAgentActors({ database, service, agentInputs, seeds });
		const session: SessionInDatabase = { database, service, agentActorServices, timeLimits };
		return { session, sceneReport };
	});
	if (timeLimits === undefined) {
		return inTransaction({ database, effect: opened });
	}
	const milliseconds = timeLimits.millisecondsForScene;
	return inTransactionWithinTime({ database, effect: opened, milliseconds, tookTooLong: new StartTookTooLong({ milliseconds }) });
};

/** The session kept in `database`, its service and the service of each agent actor it keeps, resumed from it, holding `timeLimits`, if any; `InvalidAgentOfActor` for an agent kept that is not one of the app. */
export const resumeSessionInDatabase = ({ database, timeLimits }: { readonly database: SessionDatabase; readonly timeLimits?: TimeLimits | undefined }) =>
	Effect.gen(function* () {
		const service = yield* SessionService.resume(database);
		const agentActorServices = new Map<number, AgentActorService>();
		for (let actorIndex = 0; actorIndex < service.tomaton.definition.actors.max; actorIndex++) {
			if (yield* AgentActorService.canResume({ database, actorIndex })) {
				const agentActorService = yield* AgentActorService.resume({ database, tomaton: service.tomaton, actorIndex }).pipe(
					Effect.catchTag('InvalidAgent', ({ reasons }) => Effect.fail(new InvalidAgentOfActor({ actorIndex, reasons }))),
				);
				agentActorServices.set(actorIndex, agentActorService);
			}
		}
		const session: SessionInDatabase = { database, service, agentActorServices, timeLimits };
		return session;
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

/** The action the agent actor of `state` makes for `scene`, or the failure the session ends in when the agent's rules or the tomaton's failed. */
const agentActionOf = ({ agentActorService, scene, state }: { readonly agentActorService: AgentActorService; readonly scene: number; readonly state: ActorState }) =>
	agentActorService.chooseAction({ scene, state }).pipe(
		Effect.map((actorAction) => ({ actorAction })),
		Effect.catchTag('ActorFailed', (failure) => Effect.succeed({ failure: sessionFailureOfAgent(failure) })),
		Effect.catchTag('TomatonFailed', (failure) => Effect.succeed({ failure: sessionFailureOfAgent(failure) })),
	);

/**
 * Has the agent actor of `state` choose its action for `scene` and submits it,
 * in one transaction, held to `milliseconds` when given. Gives what it chose,
 * or the failure the session ends in when the agent could not make it, or the
 * time passed first, keeping nothing of the call.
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
	const submitted = agentActionOf({ agentActorService, scene, state }).pipe(Effect.tap((chosen) => ('actorAction' in chosen ? service.submit({ ...chosen.actorAction, scene }) : Effect.void)));
	if (milliseconds === undefined) {
		return inTransaction({ database, effect: submitted });
	}
	return inTransactionWithinTime({ database, effect: submitted, milliseconds, tookTooLong: new AgentTookTooLong() }).pipe(
		Effect.catchTag('AgentTookTooLong', () => Effect.succeed({ failure: agentTookTooLongOf({ actorIndex: state.actorIndex, milliseconds }) })),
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
		const chosen = yield* submitAgentAction({ database, service, agentActorService, scene, state, milliseconds });
		if ('failure' in chosen) {
			return yield* inTransaction({ database, effect: service.endSessionInFailure({ failure: chosen.failure, listeners }) });
		}
		return undefined;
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
