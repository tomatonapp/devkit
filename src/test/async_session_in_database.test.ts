/**
 * The devkit's async session, on a database in memory: Lanes opened with its
 * agent actors, proceeded tick by tick and to its end with no clock, an agent
 * that fails frozen, and a tick and an agent held to the time they are given.
 */
import { AUDIENCE, asyncAgentActor, REVEALED, seedsOf, TICK_MILLISECONDS } from '@tomatonapp/session-service';
import { IN_MEMORY, openSessionDatabase } from '@tomatonapp/session-service/node';
import { validateApp } from '@tomatonapp/tomaton-app';
import type { TestApp } from '@tomatonapp/tomaton-app/test';
import { Effect, Ref } from 'effect';
import { describe, expect, it } from 'vitest';
import {
	type AsyncSessionInDatabase,
	type AsyncTimeLimits,
	openAsyncSessionInDatabase,
	performTickWithAgents,
	proceedAsyncSession,
	readAsyncSessionShownTo,
	resumeAsyncSessionInDatabase,
} from '../async_session_in_database.ts';
import {
	agentGivingNoAction,
	agentGoingRoundLate,
	DRAWS,
	failingAtPlace,
	FAILS,
	lanes,
	lanesFiles,
	sessionAppOf,
	startOfLanesGoingRound,
	STEPS,
	tickGoingRound,
} from './async_apps.ts';
import { agentOfActorOf } from './straight_through.ts';

/** Time limits long enough to be passed by nothing but what goes round. */
const LIMITS: AsyncTimeLimits = { millisecondsForStart: 3_000, millisecondsForTick: 100, millisecondsForAgentQuestion: 100 };

/** What a test opens a session with: a person is `undefined`, and an agent its number in the app. */
interface OpenedWith {
	readonly app?: TestApp;
	readonly actors: ReadonlyArray<number | undefined>;
	readonly seed?: number;
	readonly sessionMilliseconds?: number;
	readonly timeLimits?: AsyncTimeLimits;
}

const opening = async ({ app = lanes(), actors, seed = 1, sessionMilliseconds = 3_000, timeLimits }: OpenedWith) => {
	const database = await Effect.runPromise(openSessionDatabase(IN_MEMORY));
	return openAsyncSessionInDatabase({
		database,
		app: sessionAppOf(app),
		config: app.defaultConfig,
		agents: actors.map((agentNumber) => {
			const testAgent = agentNumber === undefined ? undefined : app.agents[agentNumber];
			return testAgent === undefined ? undefined : agentOfActorOf({ testAgent });
		}),
		seeds: seedsOf({ seed, actorCount: actors.length }),
		sessionMilliseconds,
		timeLimits,
	});
};

const opened = async (openedWith: OpenedWith): Promise<AsyncSessionInDatabase> => (await Effect.runPromise(await opening(openedWith))).session;

/** The times at which `viewer` was shown another view than the one before; each second kept begins with the view it began with. */
const changedAt = ({ session: { service }, viewer }: { readonly session: AsyncSessionInDatabase; readonly viewer: number }): ReadonlyArray<number> =>
	Effect.runSync(service.readSeconds({ viewer, from: 0, count: 1_000 }))
		.flatMap(({ lines }) => lines)
		.filter(({ view }, index, lines) => index > 0 && JSON.stringify(view) !== JSON.stringify(lines[index - 1]?.view))
		.map(({ elapsedMilliseconds }) => elapsedMilliseconds);

const performTicks = async ({ session, count }: { readonly session: AsyncSessionInDatabase; readonly count: number }) => {
	const performed = [];
	for (let tick = 0; tick < count; tick += 1) {
		performed.push(await Effect.runPromise(performTickWithAgents(session)));
	}
	return performed;
};

describe('Lanes', () => {
	it('is a valid app, and so is each change of it', async () => {
		for (const app of [lanes(), startOfLanesGoingRound(), tickGoingRound(), agentGoingRoundLate(), failingAtPlace(3), agentGivingNoAction()]) {
			await expect(Effect.runPromise(validateApp(lanesFiles(app)))).resolves.not.toThrow();
		}
	});
});

describe('openAsyncSessionInDatabase', () => {
	it('opens the session and an agent actor for each actor with an agent, and gives the tick report of the start', async () => {
		const { session, tickReport } = await Effect.runPromise(await opening({ actors: [STEPS, undefined, DRAWS] }));
		expect([[...session.agentActorServices.keys()], tickReport.elapsedMilliseconds, tickReport.changedViews.map(({ viewer }) => viewer)]).toEqual([[0, 2], 0, expect.arrayContaining([0, 1, 2, AUDIENCE])]);
	});

	it('fails when the start takes longer than it may', async () => {
		const failure = await Effect.runPromise(Effect.flip(await opening({ app: startOfLanesGoingRound(), actors: [undefined], timeLimits: { ...LIMITS, millisecondsForStart: 100 } })));
		expect(failure).toMatchObject({ _tag: 'StartTookTooLong', milliseconds: 100 });
	});
});

describe('performTickWithAgents', () => {
	it('asks each agent that is due, in actor order, and performs the tick with their actions', async () => {
		const session = await opened({ actors: [STEPS, undefined, STEPS] });
		const [first, second] = await performTicks({ session, count: 2 });
		expect([first?.agentAnswers.map(({ actorIndex, isLate }) => [actorIndex, isLate]), first?.tickReport.elapsedMilliseconds, second?.agentAnswers]).toEqual([[[0, false], [2, false]], TICK_MILLISECONDS, []]);
		expect(first?.tickReport.changedViews).toEqual([
			{ viewer: 0, view: { place: 1, drawn: -1 } },
			{ viewer: 2, view: { place: 1, drawn: -1 } },
			{ viewer: AUDIENCE, view: { place: 2, drawn: -1 } },
		]);
		expect(first?.tickMilliseconds).toBeGreaterThan(0);
	});

	it('takes what a person submitted before the tick', async () => {
		const session = await opened({ actors: [undefined, undefined] });
		Effect.runSync(session.service.submit({ actorIndex: 1, action: { step: 1 } }));
		const [first] = await performTicks({ session, count: 1 });
		expect(first?.tickReport.changedViews.map(({ viewer }) => viewer)).toEqual([1, AUDIENCE]);
	});

	it('is refused once the session is over', async () => {
		const session = await opened({ actors: [STEPS] });
		Effect.runSync(proceedAsyncSession(session));
		expect(Effect.runSync(Effect.flip(performTickWithAgents(session)))).toMatchObject({ _tag: 'Refused' });
	});

	it('freezes an agent whose rules fail, gives why once, and goes on without it', async () => {
		const session = await opened({ actors: [FAILS, STEPS] });
		const performed = await performTicks({ session, count: 40 });
		const failures = performed.flatMap(({ agentAnswers }) => agentAnswers.flatMap(({ failure }) => (failure === undefined ? [] : [failure])));
		expect(failures).toEqual([{ type: 'actor', actorIndex: 0, path: 'states.start.assigns[1].value', message: expect.any(String) }]);
		expect(Effect.runSync(Ref.get(session.agentPaces)).map(({ actorIndex, isFrozen }) => [actorIndex, isFrozen])).toEqual([[0, true], [1, false]]);
		expect(performed.flatMap(({ agentAnswers }) => agentAnswers.map(({ actorIndex }) => actorIndex))).toEqual([0, 1, 0, 1, 0, 1, 1, 1]);
	});

	it('freezes an agent whose action is none of the app\'s', async () => {
		const session = await opened({ app: agentGivingNoAction(), actors: [STEPS] });
		const [first] = await performTicks({ session, count: 1 });
		expect(first?.agentAnswers[0]?.failure).toEqual({ type: 'actor', actorIndex: 0, path: 'extractors.action', message: expect.stringContaining('step') });
	});

	it('asks an agent again that passed its time, and sends nothing for it meanwhile', async () => {
		const session = await opened({ app: agentGoingRoundLate(), actors: [STEPS, DRAWS], timeLimits: LIMITS });
		const performed = await performTicks({ session, count: 20 });
		const answers = performed.flatMap(({ agentAnswers }) => agentAnswers.filter(({ actorIndex }) => actorIndex === 0));
		expect(answers.map(({ isLate, failure }) => [isLate, failure])).toEqual([[false, undefined], [true, undefined], [true, undefined]]);
		expect([performed.at(-1)?.tickReport.isOver, Effect.runSync(session.service.readCurrentView(0))]).toEqual([false, { place: 1, drawn: -1 }]);
	});

	it('ends the session in failure when a tick passes its time, saying how long it may take', async () => {
		const session = await opened({ app: tickGoingRound(), actors: [undefined], timeLimits: { ...LIMITS, millisecondsForTick: 500 } });
		for (const step of [1, 1]) {
			Effect.runSync(session.service.submit({ actorIndex: 0, action: { step } }));
			await performTicks({ session, count: 1 });
		}
		expect([Effect.runSync(session.service.readFailure()), Effect.runSync(session.service.readStanding())]).toEqual([
			{ type: 'tomaton', path: '', message: 'the tick took more than 500 ms' },
			{ elapsedMilliseconds: TICK_MILLISECONDS, sessionMilliseconds: 3_000, isOver: true },
		]);
	});

	it('saves the agent actors when a second is finished, and not before', async () => {
		const session = await opened({ actors: [STEPS] });
		const savedAskedCount = () => (session.database.select({ context: asyncAgentActor.context }).from(asyncAgentActor).all()[0]?.context as { readonly askedCount: number }).askedCount;
		await performTicks({ session, count: 32 });
		const before = savedAskedCount();
		await performTicks({ session, count: 1 });
		expect([before, savedAskedCount()]).toEqual([0, 4]);
	});
});

describe('proceedAsyncSession', () => {
	it('proceeds a session among agents to its end with no clock, each agent asked no sooner than 250 ms apart', async () => {
		const session = await opened({ actors: [STEPS, STEPS], sessionMilliseconds: 10_000 });
		const ended = Effect.runSync(proceedAsyncSession(session));
		const asked = changedAt({ session, viewer: 0 });
		const gaps = asked.slice(1).map((time, index) => time - (asked[index] ?? 0));
		expect(Math.min(...gaps)).toBeGreaterThanOrEqual(250);
		expect(ended).toEqual({ elapsedMilliseconds: expect.any(Number), result: [asked.length, asked.length], agentFailures: [] });
		expect(ended.elapsedMilliseconds).toBeGreaterThanOrEqual(10_000 - TICK_MILLISECONDS);
	});

	it('gives the same session again from the same seeds, and another from others', async () => {
		const resultFrom = async (seed: number) => {
			const session = await opened({ actors: [DRAWS, DRAWS, DRAWS], seed, sessionMilliseconds: 10_000 });
			return [Effect.runSync(proceedAsyncSession(session)), changedAt({ session, viewer: AUDIENCE })];
		};
		expect(await resultFrom(4)).toEqual(await resultFrom(4));
		expect(await resultFrom(4)).not.toEqual(await resultFrom(5));
	});

	it('ends with its result though an agent failed, which it says', async () => {
		const session = await opened({ actors: [FAILS, STEPS] });
		const ended = Effect.runSync(proceedAsyncSession(session));
		expect([ended.result, ended.agentFailures.map(({ actorIndex }) => actorIndex)]).toEqual([[2, expect.any(Number)], [0]]);
	});

	it('gives why the session failed when the rules did, and no result', async () => {
		const session = await opened({ app: failingAtPlace(3), actors: [STEPS] });
		expect(Effect.runSync(proceedAsyncSession(session))).toEqual({
			elapsedMilliseconds: expect.any(Number),
			failure: { type: 'tomaton', path: 'main.states.start.assigns[1].value', message: expect.any(String) },
			agentFailures: [],
		});
	});
});

describe('resumeAsyncSessionInDatabase', () => {
	it('goes on from the last second kept, with the agents that were frozen still so', async () => {
		const session = await opened({ actors: [STEPS, undefined, FAILS] });
		await performTicks({ session, count: 40 });
		const resumed = Effect.runSync(resumeAsyncSessionInDatabase({ database: session.database, frozenActorIndices: [2] }));
		expect([Effect.runSync(resumed.service.readStanding()).elapsedMilliseconds, resumed.actorCount]).toEqual([990, 3]);
		const [first] = await performTicks({ session: resumed, count: 1 });
		expect(first?.agentAnswers.map(({ actorIndex }) => actorIndex)).toEqual([0]);
	});
});

describe('readAsyncSessionShownTo', () => {
	it('gives the time, the length and the view of a viewer, and the result once it is over', async () => {
		const session = await opened({ actors: [STEPS] });
		await performTicks({ session, count: 1 });
		expect(Effect.runSync(readAsyncSessionShownTo({ ...session, actorIndex: AUDIENCE }))).toEqual({ actorIndex: AUDIENCE, sessionMilliseconds: 3_000, elapsedMilliseconds: 30, view: { place: 1, drawn: -1 } });
		const { result } = Effect.runSync(proceedAsyncSession(session));
		expect(Effect.runSync(readAsyncSessionShownTo({ ...session, actorIndex: REVEALED }))).toEqual(expect.objectContaining({ view: { place: result?.[0], drawn: expect.any(Number) }, result }));
	});

	it('gives the time it failed at in place of a result, and refuses the revealed view before the end', async () => {
		const failing = await opened({ app: failingAtPlace(1), actors: [STEPS] });
		const failure = Effect.runSync(Effect.flip(readAsyncSessionShownTo({ ...failing, actorIndex: REVEALED })));
		await performTicks({ session: failing, count: 1 });
		expect([failure._tag, Effect.runSync(readAsyncSessionShownTo({ ...failing, actorIndex: 0 }))]).toEqual(['ViewerRefused', expect.objectContaining({ elapsedMilliseconds: 30, failed: { elapsedMilliseconds: 30 } })]);
	});
});
