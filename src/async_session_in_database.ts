/**
 * The devkit's session of an async app, as `session_in_database.ts` is a sync
 * one's: it opens a session in a database, with an agent actor for each actor
 * that has an agent, asks the agents and performs the ticks, in this process.
 * It reads no clock: whoever keeps the session says when each tick is
 * performed, and an app's tests and the command line have every tick performed
 * at once. It is handed an app that was validated, and validates nothing.
 *
 * Given time limits, the start, each tick and each agent's question is held to
 * its time. Given none, each takes as long as it takes, which the session
 * service's limit of states bounds.
 */
import {
	type AgentPace,
	asyncAgentActor,
	AsyncAgentActorService,
	AsyncSessionService,
	type Config,
	dueAgentsOf,
	inTransaction,
	SECOND_MILLISECONDS,
	type Seeds,
	type SessionApp,
	type SessionDatabase,
	type SessionFailure,
	TICK_MILLISECONDS,
	type TickReport,
} from '@tomatonapp/session-service';
import { Data, Duration, Effect, Ref } from 'effect';
import { type AgentOfActor, StartTookTooLong, withinTime } from './session_in_database.ts';

/** How long each call of an async session that runs the app's rules or an agent may take, in milliseconds. */
export interface AsyncTimeLimits {
	readonly millisecondsForStart: number;
	readonly millisecondsForTick: number;
	readonly millisecondsForAgentQuestion: number;
}

/** An async session held with its agent actors: its service, how many actors it has, the service of each actor that has an agent, by actor index, when each of those was last asked and whether it is frozen, and the time limits it is held to, if any. It is ahead of `database` by up to a second. */
export interface AsyncSessionInDatabase {
	readonly database: SessionDatabase;
	readonly service: AsyncSessionService;
	readonly actorCount: number;
	readonly agentActorServices: ReadonlyMap<number, AsyncAgentActorService>;
	readonly agentPaces: Ref.Ref<ReadonlyArray<AgentPace>>;
	readonly timeLimits?: AsyncTimeLimits | undefined;
}

/** What an async session is opened with. The app, its agents and each config were validated, and the caller holds the number of actors and the length to what the app's manifest takes. */
export interface AsyncSessionOpenedInDatabase {
	readonly database: SessionDatabase;
	readonly app: SessionApp;
	/** The config of the app, `{}` for one with nothing to choose. */
	readonly config: Config;
	/** The agent of each actor, in actor order: `undefined` for an actor without one. */
	readonly agents: ReadonlyArray<AgentOfActor | undefined>;
	readonly seeds: Seeds;
	readonly sessionMilliseconds: number;
	readonly timeLimits?: AsyncTimeLimits | undefined;
}

/** Why an agent is frozen: its own rules failed, or what it chose is no action of the app. `path` says where in the agent's JSON. */
export type AgentFailure = Extract<SessionFailure, { readonly type: 'actor' }>;

/** What came of asking an agent for its action. */
export interface AgentAnswer {
	readonly actorIndex: number;
	/** How long the agent took. */
	readonly milliseconds: number;
	/** Whether its time passed before it chose, so that it sends nothing this time. */
	readonly isLate: boolean;
	/** Why it is frozen from now on, when it failed. */
	readonly failure?: AgentFailure;
}

/** What a tick with its agents gave: the tick's report, how long the tick took without the agents, and the answer of each agent that was asked before it, in actor order. */
export interface TickWithAgents {
	readonly tickReport: TickReport;
	readonly tickMilliseconds: number;
	readonly agentAnswers: ReadonlyArray<AgentAnswer>;
}

/** How a whole session ended: at which time of it, with its result or why it failed, and why each agent that was frozen in it was. */
export interface AsyncSessionEnded {
	readonly elapsedMilliseconds: number;
	readonly result?: ReadonlyArray<number>;
	readonly failure?: SessionFailure;
	readonly agentFailures: ReadonlyArray<AgentFailure>;
}

/** An async session as one viewer is shown it now: whose view it is, the session's time and length, the view, and how the session ended, once it is over: one score for each actor, or the time it failed at. */
export interface AsyncSessionShown {
	readonly actorIndex: number;
	readonly sessionMilliseconds: number;
	readonly elapsedMilliseconds: number;
	readonly view: unknown;
	readonly result?: ReadonlyArray<number>;
	readonly failed?: { readonly elapsedMilliseconds: number };
}

/** A tick was stopped once it took the time a tick may take. */
class TickTookTooLong extends Data.TaggedError('TickTookTooLong') {}

/** An agent was stopped once it took the time a question may take. */
class AgentTookTooLong extends Data.TaggedError('AgentTookTooLong') {}

/** The pace of each agent actor of `agentActorServices` when none was asked since the session was opened or resumed: `frozenActorIndices` alone are not to be asked. */
const firstPacesOf = ({ agentActorServices, frozenActorIndices }: { readonly agentActorServices: ReadonlyMap<number, AsyncAgentActorService>; readonly frozenActorIndices: ReadonlyArray<number> }): ReadonlyArray<AgentPace> =>
	[...agentActorServices.keys()].map((actorIndex) => ({ actorIndex, isAnswerOut: false, isFrozen: frozenActorIndices.includes(actorIndex) }));

/** Opens the agent actor of each actor that has an agent, with that actor's seed. */
const openAgentActors = ({ database, agents, seeds }: Pick<AsyncSessionOpenedInDatabase, 'database' | 'agents' | 'seeds'>) =>
	Effect.gen(function* () {
		const agentActorServices = new Map<number, AsyncAgentActorService>();
		for (const [actorIndex, agentOfActor] of agents.entries()) {
			if (agentOfActor !== undefined) {
				agentActorServices.set(actorIndex, yield* AsyncAgentActorService.open({ database, actorIndex, actorCount: agents.length, ...agentOfActor, seed: seeds.actorSeeds[actorIndex] ?? [] }));
			}
		}
		return agentActorServices;
	});

/**
 * Opens an async session of `sessionMilliseconds` in `database`, whose tables
 * are made, among as many actors as `agents` has places, and the agent actor
 * of each that has an agent, with that actor's seed, held to the time a start
 * may take when `timeLimits` are given. Gives the session, holding
 * `timeLimits`, and the tick report of its start. A database in which it could
 * not be opened, as when the rules fail at the start, an agent's `init.json`
 * fails (`ActorFailed`), or it took too long (`StartTookTooLong`), is not to be
 * used again.
 */
export const openAsyncSessionInDatabase = ({ database, app, config, agents, seeds, sessionMilliseconds, timeLimits }: AsyncSessionOpenedInDatabase) => {
	const opened = Effect.gen(function* () {
		const { service, tickReport } = yield* AsyncSessionService.open({ database, app, config, actorCount: agents.length, seeds, sessionMilliseconds });
		const agentActorServices = yield* openAgentActors({ database, agents, seeds });
		const agentPaces = yield* Ref.make(firstPacesOf({ agentActorServices, frozenActorIndices: [] }));
		const session: AsyncSessionInDatabase = { database, service, actorCount: agents.length, agentActorServices, agentPaces, timeLimits };
		return { session, tickReport };
	});
	if (timeLimits === undefined) {
		return opened;
	}
	const milliseconds = timeLimits.millisecondsForStart;
	return withinTime({ effect: opened, milliseconds, tookTooLong: new StartTookTooLong({ milliseconds }) });
};

/** The index of each actor `database` keeps an agent actor for, in actor order. */
const readAgentActorIndices = (database: SessionDatabase): Effect.Effect<ReadonlyArray<number>> =>
	Effect.sync(() => database.select({ actorIndex: asyncAgentActor.actorIndex }).from(asyncAgentActor).orderBy(asyncAgentActor.actorIndex).all().map(({ actorIndex }) => actorIndex));

/** The async session kept in `database` with each agent actor it keeps, resumed as they were last saved, holding `timeLimits`, if any. `frozenActorIndices` are the actors whose agents were frozen, which the database does not say. */
export const resumeAsyncSessionInDatabase = ({
	database,
	frozenActorIndices,
	timeLimits,
}: {
	readonly database: SessionDatabase;
	readonly frozenActorIndices: ReadonlyArray<number>;
	readonly timeLimits?: AsyncTimeLimits | undefined;
}) =>
	Effect.gen(function* () {
		const service = yield* AsyncSessionService.resume(database);
		const agentActorServices = new Map<number, AsyncAgentActorService>();
		for (const actorIndex of yield* readAgentActorIndices(database)) {
			agentActorServices.set(actorIndex, yield* AsyncAgentActorService.resume({ database, actorIndex }));
		}
		const { actorSeeds } = yield* service.readSeeds();
		const agentPaces = yield* Ref.make(firstPacesOf({ agentActorServices, frozenActorIndices }));
		const session: AsyncSessionInDatabase = { database, service, actorCount: actorSeeds.length, agentActorServices, agentPaces, timeLimits };
		return session;
	});

/** `effect`, held to `milliseconds` when given. */
const withinTimeIfAny = <Value, Failure, TookTooLong>({
	effect,
	milliseconds,
	tookTooLong,
}: {
	readonly effect: Effect.Effect<Value, Failure>;
	readonly milliseconds: number | undefined;
	readonly tookTooLong: TookTooLong;
}): Effect.Effect<Value, Failure | TookTooLong> => (milliseconds === undefined ? effect : withinTime({ effect, milliseconds, tookTooLong }));

/** Where in an agent's JSON the action it gives comes from. */
const AGENT_ACTION_PATH = 'extractors.action';

/** Has the agent of `actorIndex` choose an action from the view its actor is shown now, and submits it. Gives why it is to be frozen, if its rules failed or it chose what is no action of the app. */
const submitAgentAction = ({ session: { service, actorCount }, actorIndex, agentActorService }: { readonly session: AsyncSessionInDatabase; readonly actorIndex: number; readonly agentActorService: AsyncAgentActorService }) =>
	Effect.gen(function* () {
		const action = yield* agentActorService.chooseAction({ actorCount, view: yield* service.readCurrentView(actorIndex) });
		yield* service.submit({ actorIndex, action });
		return undefined;
	}).pipe(
		Effect.catchTags({
			ActorFailed: ({ path, message }) => Effect.succeed<AgentFailure>({ type: 'actor', actorIndex, path, message }),
			Refused: ({ message }) => Effect.succeed<AgentFailure>({ type: 'actor', actorIndex, path: AGENT_ACTION_PATH, message }),
		}),
	);

/** Asks the agent of `actorIndex` for its action, held to its time when the session has time limits: one that passes it chooses nothing this time, and is as it was. */
const askAgent = ({ session, actorIndex, agentActorService }: { readonly session: AsyncSessionInDatabase; readonly actorIndex: number; readonly agentActorService: AsyncAgentActorService }) =>
	withinTimeIfAny({
		effect: submitAgentAction({ session, actorIndex, agentActorService }).pipe(Effect.map((failure) => ({ isLate: false, ...(failure === undefined ? {} : { failure }) }))),
		milliseconds: session.timeLimits?.millisecondsForAgentQuestion,
		tookTooLong: new AgentTookTooLong(),
	}).pipe(
		Effect.catchTag('AgentTookTooLong', () => Effect.succeed({ isLate: true })),
		Effect.timed,
		Effect.map(([duration, answered]): AgentAnswer => ({ actorIndex, milliseconds: Duration.toMillis(duration), ...answered })),
	);

/** The pace of an agent after `agentAnswer`, given to a question at `elapsedMilliseconds`, the session's time. */
const paceAfterAnswer = ({ agentPace, agentAnswer, elapsedMilliseconds }: { readonly agentPace: AgentPace; readonly agentAnswer: AgentAnswer; readonly elapsedMilliseconds: number }): AgentPace => ({
	...agentPace,
	askedAtMilliseconds: elapsedMilliseconds,
	isFrozen: agentAnswer.failure !== undefined,
});

/** Asks each agent that is due at the session's time, one after another in actor order, and keeps when each was asked and which are frozen. */
const askDueAgents = (session: AsyncSessionInDatabase) =>
	Effect.gen(function* () {
		const { elapsedMilliseconds } = yield* session.service.readStanding();
		const agentAnswers: Array<AgentAnswer> = [];
		for (const actorIndex of dueAgentsOf({ agentPaces: yield* Ref.get(session.agentPaces), elapsedMilliseconds })) {
			const agentActorService = session.agentActorServices.get(actorIndex);
			if (agentActorService !== undefined) {
				agentAnswers.push(yield* askAgent({ session, actorIndex, agentActorService }));
			}
		}
		yield* Ref.update(session.agentPaces, (agentPaces) =>
			agentPaces.map((agentPace) => {
				const agentAnswer = agentAnswers.find(({ actorIndex }) => actorIndex === agentPace.actorIndex);
				return agentAnswer === undefined ? agentPace : paceAfterAnswer({ agentPace, agentAnswer, elapsedMilliseconds });
			}),
		);
		return agentAnswers;
	});

/** The failure a session ends in when a tick took more than `milliseconds`. Naming no state, it has no path. */
const tickTookTooLongOf = (milliseconds: number): SessionFailure => ({ type: 'tomaton', path: '', message: `the tick took more than ${milliseconds} ms` });

/** Performs a tick, held to its time when the session has time limits: one that passes it ends the session in failure. Gives the tick report of what was kept. */
const performTick = ({ service, timeLimits }: AsyncSessionInDatabase) => {
	if (timeLimits === undefined) {
		return service.performTick();
	}
	const milliseconds = timeLimits.millisecondsForTick;
	return withinTime({ effect: service.performTick(), milliseconds, tookTooLong: new TickTookTooLong() }).pipe(
		Effect.catchTag('TickTookTooLong', () => service.endSessionInFailure(tickTookTooLongOf(milliseconds))),
	);
};

/** Whether the session is saved at the tick of `tickReport`: the last of its second, or of the session. */
const isSavedAt = ({ elapsedMilliseconds, isOver }: TickReport): boolean =>
	isOver || Math.floor((elapsedMilliseconds + TICK_MILLISECONDS) / SECOND_MILLISECONDS) !== Math.floor(elapsedMilliseconds / SECOND_MILLISECONDS);

/** Saves what each agent actor holds, in one transaction. */
const saveAgentActors = ({ database, agentActorServices }: AsyncSessionInDatabase): Effect.Effect<void> =>
	inTransaction({ database, effect: Effect.forEach(agentActorServices.values(), (agentActorService) => agentActorService.save(), { discard: true }) });

/**
 * Asks each agent that is due and submits what it chose, and performs the next
 * tick, with those actions and whatever was submitted since the last one; and
 * saves the agent actors whenever the session is saved. An agent that fails is
 * frozen: it is not asked again, its actor stands still, and the session goes
 * on. Refused once the session is over.
 */
export const performTickWithAgents = (session: AsyncSessionInDatabase) =>
	Effect.gen(function* () {
		const agentAnswers = yield* askDueAgents(session);
		const [duration, tickReport] = yield* Effect.timed(performTick(session));
		if (isSavedAt(tickReport)) {
			yield* saveAgentActors(session);
		}
		const tickWithAgents: TickWithAgents = { tickReport, tickMilliseconds: Duration.toMillis(duration), agentAnswers };
		return tickWithAgents;
	});

/** Proceeds the session to its end with no clock, each tick at once, and gives how it ended. An actor without an agent sends nothing. The same seeds give the same session again. */
export const proceedAsyncSession = (session: AsyncSessionInDatabase) =>
	Effect.gen(function* () {
		const { service } = session;
		const agentFailures: Array<AgentFailure> = [];
		while (!(yield* service.readStanding()).isOver) {
			const { agentAnswers } = yield* performTickWithAgents(session);
			agentFailures.push(...agentAnswers.flatMap(({ failure }) => (failure === undefined ? [] : [failure])));
		}
		const { elapsedMilliseconds, result } = yield* service.readStanding();
		const failure = yield* service.readFailure();
		const ended: AsyncSessionEnded = { elapsedMilliseconds, ...(result === undefined ? {} : { result }), ...(failure === undefined ? {} : { failure }), agentFailures };
		return ended;
	});

/** The session as the actor at `actorIndex` or the audience is shown it now, or, for `REVEALED`, as it is revealed once it is over, which is refused before that. */
export const readAsyncSessionShownTo = ({ service, actorIndex }: Pick<AsyncSessionInDatabase, 'service'> & { readonly actorIndex: number }) =>
	Effect.gen(function* () {
		const view = yield* service.readCurrentView(actorIndex);
		const { elapsedMilliseconds, sessionMilliseconds, result } = yield* service.readStanding();
		const hasFailed = (yield* service.readFailure()) !== undefined;
		const shown: AsyncSessionShown = {
			actorIndex,
			sessionMilliseconds,
			elapsedMilliseconds,
			view,
			...(result === undefined ? {} : { result }),
			...(hasFailed ? { failed: { elapsedMilliseconds } } : {}),
		};
		return shown;
	});
