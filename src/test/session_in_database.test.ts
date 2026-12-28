/**
 * The devkit, on a database in memory: Pick Up opened with its
 * agent actors and proceeded by them, compared with the same session proceeded
 * straight through with `@tomatonapp/tomaton-v1`, and each call held to the time
 * limits it is given, keeping nothing once it is past them, or to none.
 */
import { type ActorAction, readTomaton, readAgent, secretLineOf, seedsOf, toJsonLines } from '@tomatonapp/tomaton-v1';
import { inTransaction, type SessionDatabase, type SessionRecord, SessionService, sessionStanding, sessionStart, agentActor, recordLine, submittedAction, AUDIENCE } from '@tomatonapp/session-service';
import { IN_MEMORY, openSessionDatabase } from '@tomatonapp/session-service/node';
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { pickUp, proceededInMemory, take, taker } from '@tomatonapp/tomaton-v1/test';
import { type SessionInDatabase, openSessionInDatabase, proceedSession, resumeSessionInDatabase, secondsInWordsOf, type TimeLimits } from '../session_in_database.ts';
import { agentGoingRound, startGoingRound, takeGoingRound } from './going_round.ts';

/** The agent, and one that fails once it is to take from a deck that cards were taken from. */
const brokenAgentJson = (() => {
	const broken = taker();
	broken.mainFunction.states.take.assigns[0].value = 'info.deckSize < 6 ? context.counts[9] : context.counts[0]';
	return broken;
})();

/** An actor of a test's session: a person, the agent, or the agent that fails. */
type TestActor = 'person' | 'takes' | 'broken';

/** The JSON of each actor's agent in actor order, none for a person. */
const agentInputsOf = (actors: ReadonlyArray<TestActor>): ReadonlyArray<unknown> =>
	actors.map((actor) => (actor === 'person' ? undefined : actor === 'takes' ? taker() : brokenAgentJson));

/** A session of Pick Up opened in a database in memory among `actors`, from the seeds `seedsOf` makes from `seed`; no agent has chosen an action yet. */
const openedInMemory = async ({ actors, seed = 1 }: { readonly actors: ReadonlyArray<TestActor>; readonly seed?: number }): Promise<SessionInDatabase> => {
	const database = await Effect.runPromise(openSessionDatabase(IN_MEMORY));
	const seeds = seedsOf({ seed, actorCount: actors.length });
	return Effect.runSync(openSessionInDatabase({ database, tomatonInput: pickUp(), agentInputs: agentInputsOf(actors), seeds })).session;
};

/** The record of the same session proceeded straight through, the person (actor 0, if there is one) sending `actions`, and the `secret` line after it once it is over. */
const proceededStraightThrough = ({ actors, seed = 1, actions = [] }: { readonly actors: ReadonlyArray<TestActor>; readonly seed?: number; readonly actions?: ReadonlyArray<ActorAction> }): string =>
	Effect.runSync(
		Effect.gen(function* () {
			const tomaton = yield* readTomaton(pickUp());
			const agent = yield* readAgent({ tomaton, input: taker() });
			const seeds = seedsOf({ seed, actorCount: actors.length });
			const { sequencer, recorder } = proceededInMemory({ tomaton, agents: actors.map((actor) => (actor === 'person' ? undefined : agent)), seeds, personActions: actions });
			return toJsonLines([...recorder.record, ...(sequencer.isOver ? [secretLineOf(seeds)] : [])]);
		}).pipe(Effect.orDie),
	);

/** The record of a session kept in a database, as JSON Lines. */
const recordTextOf = (session: SessionInDatabase): string => toJsonLines(Effect.runSync(session.service.readRecord()) as SessionRecord);

/** Every table of `database`, as it is now. */
const tablesOf = (database: SessionDatabase) => ({
	sessionStart: database.select().from(sessionStart).all(),
	sessionStanding: database.select().from(sessionStanding).all(),
	submittedAction: database.select().from(submittedAction).all(),
	recordLine: database.select().from(recordLine).all(),
	agentActor: database.select().from(agentActor).all(),
});

/** `service`, but that its call `name` first takes the tables of `database` as they are before it, which `tablesBefore` gives of its last call, and, when `endless`, never ends once it has run and written; each other method is its own. */
const watchedBefore = <Service extends object>({
	service,
	name,
	database,
	endless = false,
}: {
	readonly service: Service;
	readonly name: keyof Service;
	readonly database: SessionDatabase;
	readonly endless?: boolean;
}) => {
	let tables: ReturnType<typeof tablesOf> | undefined;
	const watched = new Proxy(service, {
		get: (target, property) => {
			const value: unknown = Reflect.get(target, property, target);
			if (typeof value !== 'function') {
				return value;
			}
			if (property !== name) {
				return value.bind(target);
			}
			return (...args: Array<unknown>) =>
				Effect.suspend(() => {
					tables = tablesOf(database);
					const called: Effect.Effect<unknown, unknown> = value.apply(target, args);
					return endless ? called.pipe(Effect.andThen(Effect.never)) : called;
				});
		},
	});
	return { watched, tablesBefore: () => tables };
};

describe('openSessionInDatabase', () => {
	it('opens the session and an agent actor for each actor with an agent, and gives the scene report of the start, which names the agents among the awaited actors', async () => {
		const database = await Effect.runPromise(openSessionDatabase(IN_MEMORY));
		const seeds = seedsOf({ seed: 1, actorCount: 3 });
		const { session, sceneReport } = Effect.runSync(openSessionInDatabase({ database, tomatonInput: pickUp(), agentInputs: agentInputsOf(['takes', 'person', 'takes']), seeds, listeners: [AUDIENCE] }));
		expect([[...session.agentActorServices.keys()], database.select({ actorIndex: agentActor.actorIndex }).from(agentActor).all()]).toEqual([[0, 2], [{ actorIndex: 0 }, { actorIndex: 2 }]]);
		expect([sceneReport.recorded.map(({ type }) => type), sceneReport.liveSessions[0]?.awaitedActors]).toEqual([['start'], [0]]);
	});

	it('keeps nothing, and names the actor, when the agent of an actor is not one of the tomaton', async () => {
		const database = await Effect.runPromise(openSessionDatabase(IN_MEMORY));
		const invalidAgent = { ...taker(), schemaVersion: 9 };
		const failure = Effect.runSync(Effect.flip(openSessionInDatabase({ database, tomatonInput: pickUp(), agentInputs: [undefined, invalidAgent, undefined], seeds: seedsOf({ seed: 1, actorCount: 3 }) })));
		expect([failure._tag, failure._tag === 'InvalidAgentOfActor' && failure.actorIndex, database.select().from(agentActor).all()]).toEqual(['InvalidAgentOfActor', 1, []]);
	});
});

describe('resumeSessionInDatabase', () => {
	it('resumes the session and each agent actor it keeps', async () => {
		const opened = await openedInMemory({ actors: ['takes', 'person', 'takes'] });
		const resumed = Effect.runSync(resumeSessionInDatabase({ database: opened.database }));
		expect([[...resumed.agentActorServices.keys()], Effect.runSync(resumed.service.readSceneStanding())]).toEqual([[0, 2], Effect.runSync(opened.service.readSceneStanding())]);
	});
});

describe('proceedSession', () => {
	it('proceeds a session among agents to its end, a scene report for each scene, with the record of the session proceeded straight through', async () => {
		const actors: ReadonlyArray<TestActor> = ['takes', 'takes', 'takes', 'takes'];
		const session = await openedInMemory({ actors, seed: 3 });
		const sceneReports = Effect.runSync(proceedSession(session));
		expect(sceneReports.map((sceneReport) => sceneReport.isOver)).toEqual([false, true]);
		expect(recordTextOf(session)).toBe(proceededStraightThrough({ actors, seed: 3 }));
	});

	it('stops where the scene waits for a person, and makes nothing and applies nothing when it is proceeded again', async () => {
		const actors: ReadonlyArray<TestActor> = ['person', 'takes', 'takes'];
		const session = await openedInMemory({ actors });
		expect(Effect.runSync(proceedSession(session))).toEqual([]);
		expect(Effect.runSync(session.service.readSceneStanding())).toEqual({ scene: 1, isOver: false, activeActors: [0], isSceneReady: false, actorsYetToSubmit: [0] });
		const record = recordTextOf(session);
		expect(Effect.runSync(proceedSession(session))).toEqual([]);
		expect(recordTextOf(session)).toBe(record);
	});

	it("performs the scene a person's action made ready, and on until the scene waits for a person again, as the session proceeded straight through", async () => {
		const actors: ReadonlyArray<TestActor> = ['person', 'takes', 'person'];
		const session = await openedInMemory({ actors, seed: 4 });
		Effect.runSync(proceedSession(session));
		Effect.runSync(inTransaction({ database: session.database, effect: session.service.submit({ actorIndex: 0, scene: 1, action: take(1) }) }));
		expect(Effect.runSync(proceedSession(session)).map((sceneReport) => sceneReport.isOver)).toEqual([false, false]);
		expect(Effect.runSync(session.service.readSceneStanding()).actorsYetToSubmit).toEqual([2]);
		expect(recordTextOf(session)).toBe(proceededStraightThrough({ actors, seed: 4, actions: [{ actorIndex: 0, action: take(1) }] }));
	});

	it('is the same when the session is resumed from its database between every call', async () => {
		const actors: ReadonlyArray<TestActor> = ['takes', 'takes', 'takes', 'takes'];
		const { database } = await openedInMemory({ actors, seed: 3 });
		const resumedOnce = Effect.runSync(resumeSessionInDatabase({ database }));
		Effect.runSync(proceedSession(resumedOnce));
		expect(recordTextOf(Effect.runSync(resumeSessionInDatabase({ database })))).toBe(proceededStraightThrough({ actors, seed: 3 }));
	});

	it('gives the live session of each listener in each scene report, with the views it brought', async () => {
		const session = await openedInMemory({ actors: ['takes', 'takes', 'takes'] });
		const sceneReports = Effect.runSync(proceedSession({ ...session, listeners: [1, AUDIENCE] }));
		expect(sceneReports.map((sceneReport) => sceneReport.liveSessions.map(({ actorIndex }) => actorIndex))).toEqual(sceneReports.map(() => [1, AUDIENCE]));
		expect(sceneReports.flatMap((sceneReport) => sceneReport.liveSessions[0]?.views ?? []).length).toBeGreaterThan(0);
	});

	it('ends the session in failure when an agent fails, keeping what was applied before, and applies nothing more', async () => {
		const session = await openedInMemory({ actors: ['broken', 'broken', 'broken'] });
		const sceneReports = Effect.runSync(proceedSession(session));
		expect(sceneReports.at(-1)?.failure).toMatchObject({ type: 'actor', actorIndex: 1, path: 'mainFunction.states.take.assigns.0.value' });
		expect(Effect.runSync(session.service.readRecord()).map((line) => line.type)).toEqual(['start', 'scene', 'failed', 'secret']);
		expect(Effect.runSync(proceedSession(session))).toEqual([]);
	});
});

describe('the time limits', () => {
	/** A tenth of a second for each call. */
	const TENTH: TimeLimits = { millisecondsForScene: 100, millisecondsForAgentQuestion: 100 };

	/** A session of Pick Up among three agents, the first `agentInput`, opened in a database in memory from `tomatonInput` with no time limits, so that its start is never late; a test of a late scene or action gives it `TENTH` after. */
	const openedAmongAgents = async ({ tomatonInput = pickUp(), agentInput = taker() }: { readonly tomatonInput?: unknown; readonly agentInput?: unknown } = {}) => {
		const database = await Effect.runPromise(openSessionDatabase(IN_MEMORY));
		const agentInputs = [agentInput, taker(), taker()];
		return Effect.runPromise(openSessionInDatabase({ database, tomatonInput, agentInputs, seeds: seedsOf({ seed: 1, actorCount: 3 }), listeners: [AUDIENCE] }));
	};

	it('stop a start that goes round once it has taken the time of a scene, keeping nothing', async () => {
		const database = await Effect.runPromise(openSessionDatabase(IN_MEMORY));
		const before = tablesOf(database);
		const started = performance.now();
		const failure = await Effect.runPromise(
			Effect.flip(openSessionInDatabase({ database, tomatonInput: startGoingRound(), agentInputs: agentInputsOf(['takes', 'takes', 'takes']), seeds: seedsOf({ seed: 1, actorCount: 3 }), timeLimits: TENTH })),
		);
		expect([failure, performance.now() - started < 1_000, Effect.runSync(SessionService.canResume(database)), tablesOf(database)]).toEqual([
			expect.objectContaining({ _tag: 'StartTookTooLong', milliseconds: 100 }),
			true,
			false,
			before,
		]);
	});

	it('end the session in a failure of the tomaton, naming no state, once a scene that goes round has taken its time, keeping nothing of the scene, which the live session says', async () => {
		const { session } = await openedAmongAgents({ tomatonInput: takeGoingRound() });
		const { watched, tablesBefore } = watchedBefore({ service: session.service, name: 'performScene', database: session.database });
		const sceneReports = await Effect.runPromise(proceedSession({ ...session, timeLimits: TENTH, service: watched, listeners: [AUDIENCE] }));
		expect([sceneReports.at(-1)?.failure, sceneReports.at(-1)?.isOver, sceneReports.at(-1)?.liveSessions[0]?.failed]).toEqual([
			{ type: 'tomaton', path: '', message: 'the scene took more than 0.1 seconds' },
			true,
			{ scene: 1 },
		]);
		const before = tablesBefore();
		const after = tablesOf(session.database);
		expect([after.sessionStart, after.agentActor, after.recordLine.slice(0, before?.recordLine.length), after.recordLine.slice(before?.recordLine.length).map(({ type }) => type)]).toEqual([
			before?.sessionStart,
			before?.agentActor,
			before?.recordLine,
			['failed', 'secret'],
		]);
	});

	it('roll back what a scene wrote before its time passed', async () => {
		const { session } = await openedAmongAgents();
		const { watched, tablesBefore } = watchedBefore({ service: session.service, name: 'performScene', database: session.database, endless: true });
		const sceneReports = await Effect.runPromise(proceedSession({ ...session, timeLimits: TENTH, service: watched, listeners: [AUDIENCE] }));
		const before = tablesBefore();
		const after = tablesOf(session.database);
		expect([sceneReports.map(({ failure }) => failure), after.recordLine.slice(0, before?.recordLine.length), after.recordLine.slice(before?.recordLine.length).map(({ type }) => type)]).toEqual([
			[{ type: 'tomaton', path: '', message: 'the scene took more than 0.1 seconds' }],
			before?.recordLine,
			['failed', 'secret'],
		]);
	});

	it("end the session in a failure of the agent's actor, naming no state, once its question has taken its time, keeping nothing of its action", async () => {
		const { session } = await openedAmongAgents({ agentInput: agentGoingRound() });
		const goingRound = session.agentActorServices.get(0);
		if (goingRound === undefined) {
			throw new Error('actor 0 has no agent');
		}
		const { watched, tablesBefore } = watchedBefore({ service: goingRound, name: 'chooseAction', database: session.database });
		const agentActorServices = new Map(session.agentActorServices).set(0, watched);
		const sceneReports = await Effect.runPromise(proceedSession({ ...session, timeLimits: TENTH, agentActorServices, listeners: [AUDIENCE] }));
		expect([sceneReports.at(-1)?.failure, sceneReports.at(-1)?.liveSessions[0]?.failed]).toEqual([
			{ type: 'actor', actorIndex: 0, path: '', message: 'the agent did not choose its action within 0.1 seconds' },
			{ scene: 1 },
		]);
		const before = tablesBefore();
		const after = tablesOf(session.database);
		expect([after.sessionStart, after.agentActor, after.recordLine.slice(0, before?.recordLine.length), after.recordLine.slice(before?.recordLine.length).map(({ type }) => type)]).toEqual([
			before?.sessionStart,
			before?.agentActor,
			before?.recordLine,
			['failed', 'secret'],
		]);
	});

	it('are held by a session resumed with them, and by none resumed without', async () => {
		const { session } = await openedAmongAgents({ tomatonInput: takeGoingRound() });
		const resumed = Effect.runSync(resumeSessionInDatabase({ database: session.database, timeLimits: TENTH }));
		expect([session.timeLimits, resumed.timeLimits]).toEqual([undefined, TENTH]);
		const sceneReports = await Effect.runPromise(proceedSession(resumed));
		expect(sceneReports.at(-1)?.failure).toEqual({ type: 'tomaton', path: '', message: 'the scene took more than 0.1 seconds' });
	});

	it('are none when none are given: a scene that goes round runs, as it can synchronously, until MAX_TRANSITIONS_TAKEN ends it', async () => {
		const { session } = await openedAmongAgents({ tomatonInput: takeGoingRound() });
		const sceneReports = Effect.runSync(proceedSession(session));
		expect(sceneReports.at(-1)?.failure).toMatchObject({
			type: 'tomaton',
			path: 'mainFunction.states.ponder',
			message: 'more than 10000 transitions were taken without the tomaton stopping to wait for its actors; the transient states probably lead back to one another without end',
		});
	});
});

describe('secondsInWordsOf', () => {
	it('says a number of milliseconds in seconds, one second as one', () => {
		expect([secondsInWordsOf(3_000), secondsInWordsOf(1_000), secondsInWordsOf(500)]).toEqual(['3 seconds', '1 second', '0.5 seconds']);
	});
});
