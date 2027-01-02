/**
 * The devkit, on a database in memory: Pick Up opened with its
 * agent actors and proceeded by them, compared with the same session proceeded
 * straight through, and each call held to the time limits it is given, keeping
 * nothing once it is past them, or to none.
 */
import { inTransaction, type SessionDatabase, SyncSessionService, sessionStanding, sessionStart, agentActor, recordLine, submittedAction, AUDIENCE, REVEALED, seedsOf, toJsonLines } from '@tomatonapp/session-service';
import { IN_MEMORY, openSessionDatabase } from '@tomatonapp/session-service/node';
import { allAtOnce, type Draft, guess, ownNumber, pickUp, take, type TestApp } from '@tomatonapp/tomaton-app/test';
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { type SessionInDatabase, type SessionOpenedInDatabase, openSessionInDatabase, proceedSession, readSessionShownTo, resumeSessionInDatabase, secondsInWordsOf, type TimeLimits } from '../session_in_database.ts';
import { agentPastTheLimit } from './changed_apps.ts';
import { agentGoingRound, startGoingRound, takeGoingRound } from './going_round.ts';
import { agentOfActorOf, recordStraightThrough } from './straight_through.ts';

/** An actor of a test's session: a person, or the number of an agent of the app; of Pick Up, 0 takes one card and 1 fails. */
type TestActor = number | undefined;

/** Opens a session of `app` in a database in memory among `actors`, from the seeds `seedsOf` makes from `seed`; no agent has chosen an action yet. */
const opened = async ({
	app = pickUp(),
	actors,
	seed = 1,
	...rest
}: { readonly app?: TestApp; readonly actors: ReadonlyArray<TestActor>; readonly seed?: number } & Pick<SessionOpenedInDatabase, 'listeners'>) => {
	const database = await Effect.runPromise(openSessionDatabase(IN_MEMORY));
	const agents = actors.map((agentNumber) => {
		const testAgent = agentNumber === undefined ? undefined : app.agents[agentNumber];
		return testAgent === undefined ? undefined : agentOfActorOf({ testAgent });
	});
	return Effect.runSync(openSessionInDatabase({ database, app, config: app.defaultConfig, agents, seeds: seedsOf({ seed, actorCount: actors.length }), ...rest }));
};

/** The session `opened` opens. */
const openedInMemory = async (given: Parameters<typeof opened>[0]): Promise<SessionInDatabase> => (await opened(given)).session;

/** The record of the same session of Pick Up proceeded straight through. */
const proceededStraightThrough = ({ actors, seed = 1, actions = [] }: { readonly actors: ReadonlyArray<TestActor>; readonly seed?: number; readonly actions?: ReadonlyArray<ReturnType<typeof take>> }) =>
	recordStraightThrough({ app: pickUp(), agentNumbers: actors, seed, actions });

/** The record of a session kept in a database, as JSON Lines. */
const recordTextOf = (session: SessionInDatabase): string => toJsonLines(Effect.runSync(session.service.readRecord()));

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
		const { session, sceneReport } = await opened({ actors: [0, undefined, 0], listeners: [AUDIENCE] });
		const { database } = session;
		expect([[...session.agentActorServices.keys()], database.select({ actorIndex: agentActor.actorIndex }).from(agentActor).all()]).toEqual([[0, 2], [{ actorIndex: 0 }, { actorIndex: 2 }]]);
		expect([sceneReport.recorded.map(({ type }) => type), sceneReport.liveSessions[0]?.awaitedActors]).toEqual([['start'], [0]]);
	});

	it('keeps nothing when no tomaton can be made of the app, which whoever hands it was to validate', async () => {
		const database = await Effect.runPromise(openSessionDatabase(IN_MEMORY));
		const before = tablesOf(database);
		const failure = Effect.runSync(Effect.flip(openSessionInDatabase({ database, app: { ...pickUp(), main: {} }, config: {}, agents: [undefined, undefined], seeds: seedsOf({ seed: 1, actorCount: 2 }) })));
		expect([failure._tag, tablesOf(database)]).toEqual(['InvalidTomaton', before]);
	});

	/** Opens All at Once, changed by `change`, over after one scene, whose scores start at each actor's index, among its agent at each of `greatestNumbers`. */
	const openingAllAtOnce = async ({ greatestNumbers, change = () => undefined }: { readonly greatestNumbers: ReadonlyArray<number>; readonly change?: (agent: Draft) => void }) => {
		const database = await Effect.runPromise(openSessionDatabase(IN_MEMORY));
		const app = allAtOnce();
		const [testAgent] = app.agents;
		if (testAgent === undefined) {
			throw new Error('All at Once has an agent');
		}
		change(testAgent);
		const agents = greatestNumbers.map((greatestNumber) => agentOfActorOf({ testAgent, config: { greatestNumber } }));
		const config = { sceneCount: 1, startingScore: 'own-index', isAnyNumberAdded: false };
		return { database, opening: openSessionInDatabase({ database, app, config, agents, seeds: seedsOf({ seed: 1, actorCount: agents.length }) }) };
	};

	it("prepares the session with the app's config, and each agent actor with its own, so two actors of one agent differ", async () => {
		const { opening } = await openingAllAtOnce({ greatestNumbers: [1, 1, 5] });
		const { session } = Effect.runSync(opening);
		const contexts = session.database.select({ context: agentActor.context }).from(agentActor).all();
		expect(contexts.map(({ context }) => context)).toEqual([1, 1, 5].map((greatestNumber) => ({ number: 0, greatestNumber })));
		const [performed] = await Effect.runPromise(proceedSession({ ...session, listeners: [AUDIENCE] }));
		expect([performed?.isOver, Effect.runSync(session.service.readRecord()).at(-2)]).toEqual([true, { type: 'end', scenes: 1, result: [1, 2, expect.any(Number)] }]);
	});

	it("keeps nothing when an agent's init.json fails, and says whose", async () => {
		const { database, opening } = await openingAllAtOnce({
			greatestNumbers: [1, 5],
			change: ({ init }) => {
				init.states.start.assigns[0].value.expression = '[1, 2][config.greatestNumber]';
			},
		});
		const before = tablesOf(database);
		expect([Effect.runSync(Effect.flip(opening)), tablesOf(database)]).toEqual([expect.objectContaining({ _tag: 'ActorFailed', actorIndex: 1, path: 'init.states.start.assigns[0].value' }), before]);
	});
});

describe('resumeSessionInDatabase', () => {
	it('resumes the session and each agent actor it keeps', async () => {
		const opened = await openedInMemory({ actors: [0, undefined, 0] });
		const resumed = Effect.runSync(resumeSessionInDatabase({ database: opened.database }));
		expect([[...resumed.agentActorServices.keys()], Effect.runSync(resumed.service.readSceneStanding())]).toEqual([[0, 2], Effect.runSync(opened.service.readSceneStanding())]);
	});
});

describe('proceedSession', () => {
	it('proceeds a session among agents to its end, a scene report for each scene, with the record of the session proceeded straight through', async () => {
		const actors: ReadonlyArray<TestActor> = [0, 0, 0, 0];
		const session = await openedInMemory({ actors, seed: 3 });
		const sceneReports = Effect.runSync(proceedSession(session));
		expect(sceneReports.map((sceneReport) => sceneReport.isOver)).toEqual([false, false, false, false, false, true]);
		expect(recordTextOf(session)).toBe(await proceededStraightThrough({ actors, seed: 3 }));
	});

	it('stops where the scene waits for a person, and makes nothing and applies nothing when it is proceeded again', async () => {
		const actors: ReadonlyArray<TestActor> = [undefined, 0, 0];
		const session = await openedInMemory({ actors });
		expect(Effect.runSync(proceedSession(session))).toEqual([]);
		expect(Effect.runSync(session.service.readSceneStanding())).toEqual({ scene: 1, isOver: false, activeActors: [0], isSceneReady: false, actorsYetToSubmit: [0] });
		const record = recordTextOf(session);
		expect(Effect.runSync(proceedSession(session))).toEqual([]);
		expect(recordTextOf(session)).toBe(record);
	});

	it("performs the scene a person's action made ready, and on until the scene waits for a person again, as the session proceeded straight through", async () => {
		const actors: ReadonlyArray<TestActor> = [undefined, 0, undefined];
		const session = await openedInMemory({ actors, seed: 4 });
		Effect.runSync(proceedSession(session));
		Effect.runSync(inTransaction({ database: session.database, effect: session.service.submit({ actorIndex: 0, scene: 1, action: take(1) }) }));
		expect(Effect.runSync(proceedSession(session)).map((sceneReport) => sceneReport.isOver)).toEqual([false, false]);
		expect(Effect.runSync(session.service.readSceneStanding()).actorsYetToSubmit).toEqual([2]);
		expect(recordTextOf(session)).toBe(await proceededStraightThrough({ actors, seed: 4, actions: [take(1)] }));
	});

	it('is the same when the session is resumed from its database between every call', async () => {
		const actors: ReadonlyArray<TestActor> = [0, 0, 0, 0];
		const { database } = await openedInMemory({ actors, seed: 3 });
		const resumedOnce = Effect.runSync(resumeSessionInDatabase({ database }));
		Effect.runSync(proceedSession(resumedOnce));
		expect(recordTextOf(Effect.runSync(resumeSessionInDatabase({ database })))).toBe(await proceededStraightThrough({ actors, seed: 3 }));
	});

	it('gives the live session of each listener in each scene report, with the views it brought', async () => {
		const session = await openedInMemory({ actors: [0, 0, 0] });
		const sceneReports = Effect.runSync(proceedSession({ ...session, listeners: [1, AUDIENCE] }));
		expect(sceneReports.map((sceneReport) => sceneReport.liveSessions.map(({ actorIndex }) => actorIndex))).toEqual(sceneReports.map(() => [1, AUDIENCE]));
		expect(sceneReports.flatMap((sceneReport) => sceneReport.liveSessions[0]?.views ?? []).length).toBeGreaterThan(0);
	});

	it('ends the session in failure when an agent fails, keeping what was applied before, and applies nothing more', async () => {
		const session = await openedInMemory({ actors: [0, 1, 0] });
		const sceneReports = Effect.runSync(proceedSession(session));
		expect(sceneReports.at(-1)?.failure).toMatchObject({ type: 'actor', actorIndex: 1, path: 'states.start.assigns[0].value' });
		expect(Effect.runSync(session.service.readRecord()).map((line) => line.type)).toEqual(['start', 'scene', 'failed', 'secret']);
		expect(Effect.runSync(proceedSession(session))).toEqual([]);
	});

	it("ends the session in the agent's failure at once when what it chose is past a limit of `Action`, its row as it was before it was asked", async () => {
		const session = await openedInMemory({ app: agentPastTheLimit(), actors: [0, 1, 0] });
		const before = tablesOf(session.database);
		const sceneReports = Effect.runSync(proceedSession(session));
		const after = tablesOf(session.database);
		expect([sceneReports.length, sceneReports.at(-1)?.isOver, sceneReports.at(-1)?.failure]).toEqual([2, true, { type: 'actor', actorIndex: 1, path: 'extractors.action', message: expect.stringContaining('3') }]);
		expect([after.agentActor[1], after.submittedAction, after.recordLine.map(({ type }) => type)]).toEqual([before.agentActor[1], [], ['start', 'scene', 'failed', 'secret']]);
	});
});

describe('the time limits', () => {
	/** A tenth of a second for each call. */
	const TENTH: TimeLimits = { millisecondsForScene: 100, millisecondsForAgentQuestion: 100 };

	/** A session of `app` among three of its agent 0, opened with no time limits, so that its start is never late; a test of a late scene or action gives it `TENTH` after. */
	const openedAmongAgents = (app: TestApp = pickUp()): Promise<SessionInDatabase> => openedInMemory({ app, actors: [0, 0, 0] });

	it('stop a start that goes round once it has taken the time of a scene, keeping nothing', async () => {
		const database = await Effect.runPromise(openSessionDatabase(IN_MEMORY));
		const before = tablesOf(database);
		const started = performance.now();
		const failure = await Effect.runPromise(
			Effect.flip(openSessionInDatabase({ database, app: startGoingRound(), config: {}, agents: [undefined, undefined, undefined], seeds: seedsOf({ seed: 1, actorCount: 3 }), timeLimits: TENTH })),
		);
		expect([failure, performance.now() - started < 1_000, Effect.runSync(SyncSessionService.canResume(database)), tablesOf(database)]).toEqual([
			expect.objectContaining({ _tag: 'StartTookTooLong', milliseconds: 100 }),
			true,
			false,
			before,
		]);
	});

	it('end the session in a failure of the tomaton, naming no state, once a scene that goes round has taken its time, keeping nothing of the scene, which the live session says', async () => {
		const session = await openedAmongAgents(takeGoingRound());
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
		const session = await openedAmongAgents();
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
		const session = await openedAmongAgents(agentGoingRound());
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
		const session = await openedAmongAgents(takeGoingRound());
		const resumed = Effect.runSync(resumeSessionInDatabase({ database: session.database, timeLimits: TENTH }));
		expect([session.timeLimits, resumed.timeLimits]).toEqual([undefined, TENTH]);
		const sceneReports = await Effect.runPromise(proceedSession(resumed));
		expect(sceneReports.at(-1)?.failure).toEqual({ type: 'tomaton', path: '', message: 'the scene took more than 0.1 seconds' });
	});

	it('are none when none are given: a scene that goes round runs, as it can synchronously, until the limit of states ends it', async () => {
		const session = await openedAmongAgents(takeGoingRound());
		const sceneReports = Effect.runSync(proceedSession(session));
		expect(sceneReports.at(-1)?.failure).toMatchObject({
			type: 'tomaton',
			path: 'main.states',
			message: 'went through more than 10000 states',
		});
	});
});

describe('secondsInWordsOf', () => {
	it('says a number of milliseconds in seconds, one second as one', () => {
		expect([secondsInWordsOf(3_000), secondsInWordsOf(1_000), secondsInWordsOf(500)]).toEqual(['3 seconds', '1 second', '0.5 seconds']);
	});
});

describe('readSessionShownTo', () => {
	it('gives an actor and the audience theirs at any time, and the revealed views once the session is over alone', async () => {
		const { service } = await openedInMemory({ app: ownNumber(), actors: [undefined, undefined] });
		const readFor = (actorIndex: number) => readSessionShownTo({ service, actorIndex });
		const checkRefused = () => expect(Effect.runSync(Effect.flip(readFor(REVEALED)))).toMatchObject({ _tag: 'RecordRefused', reason: 'not_revealed' });
		for (const actorIndex of [0, 1]) {
			checkRefused();
			expect([0, 1, AUDIENCE].map((viewer) => Effect.runSync(readFor(viewer)).views.length)).toEqual([0, 1, AUDIENCE].map(() => actorIndex + 1));
			Effect.runSync(service.submit({ actorIndex, scene: actorIndex + 1, action: guess(1) }));
			Effect.runSync(service.performScene({ listeners: [] }));
		}
		const { views } = Effect.runSync(readFor(REVEALED));
		expect(views.map(({ views: [view] }) => [...(view as { readonly numbers: ReadonlyArray<number> }).numbers].sort())).toEqual([[1, 2], [1, 2], [1, 2]]);
	});
});
