/** The async rooms held open, on a test clock: counted down to, their ticks performed and told, a person's actions taken, resumed after the devkit stopped, and what is printed. */
import type { AsyncSession } from '@tomatonapp/session-controller/async-room-messages';
import { AUDIENCE, type TickReport } from '@tomatonapp/session-service';
import { Effect } from 'effect';
import { TestClock } from 'effect/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Artifact, type GivenActor, readArtifactStart } from '../../../artifacts/artifacts.ts';
import { startAsyncArtifact } from '../../../artifacts/async_artifacts.ts';
import type { AsyncTimeLimits } from '../../../async_session_in_database.ts';
import { agentGoingRoundLate, FAILS, overAtPlace, STEPS, tickGoingRound, writeLanes } from '../../../test/async_apps.ts';
import { rootSeedsFrom } from '../../../test/root_seeds.ts';
import { APP_ID } from '../../../test/test_app.ts';
import { AsyncRoomSockets } from '../async_room_sockets.ts';
import { ASYNC_TIME_LIMITS, type AsyncRoom, AsyncRooms } from '../async_rooms.ts';
import { OpenSessions } from '../open_sessions.ts';

const written = { lanes: writeLanes({ name: 'async-rooms' }), short: writeLanes({ name: 'async-rooms-short', app: overAtPlace(2) }), slowTick: writeLanes({ name: 'async-rooms-slow-tick', app: tickGoingRound() }), slowAgent: writeLanes({ name: 'async-rooms-slow-agent', app: agentGoingRoundLate() }) };
afterAll(() => {
	for (const app of Object.values(written)) {
		app.remove();
	}
});

/** What was printed, a line each. */
let printed: Array<string>;
beforeEach(() => {
	printed = [];
	vi.spyOn(console, 'log').mockImplementation((line) => printed.push(String(line)));
});
afterEach(() => {
	vi.restoreAllMocks();
});

const PERSON: GivenActor = { type: 'person' };
const agentOf = (agentNumber: number): GivenActor => ({ type: 'agent', id: String(agentNumber) });

/** Sockets none of which is open, that keep what the sockets of `viewers` would be told. */
class ToldSockets extends AsyncRoomSockets {
	readonly told: Array<{ readonly sessions: ReadonlyArray<AsyncSession> } | { readonly tickReport: TickReport }> = [];
	readonly #viewers: ReadonlyArray<number>;
	constructor(viewers: ReadonlyArray<number>) {
		super();
		this.#viewers = viewers;
	}
	override viewersOf(): ReadonlyArray<number> {
		return this.#viewers;
	}
	override tellSessions({ asyncSessions }: { readonly asyncSessions: ReadonlyArray<AsyncSession> }): void {
		this.told.push({ sessions: asyncSessions });
	}
	override tellViews({ tickReport }: { readonly tickReport: TickReport }): void {
		this.told.push({ tickReport });
	}
	/** How the sockets were told the session stands, each time. */
	get sessionsTold(): ReadonlyArray<ReadonlyArray<AsyncSession>> {
		return this.told.flatMap((one) => ('sessions' in one ? [one.sessions] : []));
	}
}

const roomsWith = ({ viewers = [0, AUDIENCE], timeLimits }: { readonly viewers?: ReadonlyArray<number>; readonly timeLimits?: AsyncTimeLimits } = {}) => {
	const sockets = new ToldSockets(viewers);
	return { sockets, rooms: new AsyncRooms({ sessions: new OpenSessions(), sockets, ...(timeLimits === undefined ? {} : { timeLimits }) }) };
};

/** Opens a room of `app` in `rooms`, whose countdown starts now. */
const opening = ({ rooms, app = written.lanes, actors = [PERSON, agentOf(STEPS)], sessionSeconds = 10 }: { readonly rooms: AsyncRooms; readonly app?: typeof written.lanes; readonly actors?: ReadonlyArray<GivenActor>; readonly sessionSeconds?: number }) =>
	startAsyncArtifact({ appDirectory: app.appDirectory, artifactDirectory: app.artifactDirectory, appId: APP_ID, actors, rootSeeds: rootSeedsFrom({ seed: 1, actorCount: actors.length }), sessionSeconds, countdownSeconds: 5, timeLimits: rooms.timeLimits }).pipe(
		Effect.flatMap((opened) => rooms.add(opened)),
	);

const standingOf = (room: AsyncRoom) => Effect.runSync(room.session.service.readStanding());

/** Runs `effect` on a test clock. */
const onTestClock = <Value, Failure>(effect: Effect.Effect<Value, Failure>): Promise<Value> => Effect.runPromise(effect.pipe(Effect.provide(TestClock.layer())));

/** What `artifact` says of itself, which has to be an async room's. */
const readStart = (artifact: Artifact) =>
	readArtifactStart(artifact).pipe(Effect.flatMap((start) => (start?.type === 'async' ? Effect.succeed(start) : Effect.die(new Error('no async room')))));

describe('ASYNC_TIME_LIMITS', () => {
	it('are half a second for a tick and a second for an agent', () => {
		expect(ASYNC_TIME_LIMITS).toEqual({ millisecondsForStart: 3_000, millisecondsForTick: 500, millisecondsForAgentQuestion: 1_000 });
	});
});

describe('a room just opened', () => {
	it('performs nothing during its countdown, and then tells every socket that the session starts and performs its first tick', async () => {
		const { rooms, sockets } = roomsWith();
		await onTestClock(
			Effect.gen(function* () {
				const room = yield* opening({ rooms });
				yield* TestClock.adjust(3_000);
				expect([standingOf(room).elapsedMilliseconds, yield* rooms.readSession({ room, actorIndex: 0 })]).toEqual([0, expect.objectContaining({ actorIndex: 0, millisecondsUntilStart: 2_000, elapsedMilliseconds: 0 })]);
				yield* TestClock.adjust(1_999);
				expect([standingOf(room).elapsedMilliseconds, sockets.told]).toEqual([0, []]);
				yield* TestClock.adjust(1);
				expect([standingOf(room).elapsedMilliseconds, (yield* rooms.readSession({ room, actorIndex: 0 })).millisecondsUntilStart]).toEqual([30, 0]);
				expect(sockets.told).toEqual([
					{ sessions: [0, AUDIENCE].map((actorIndex) => expect.objectContaining({ actorIndex, millisecondsUntilStart: 0, elapsedMilliseconds: 0 })) },
					{ tickReport: expect.objectContaining({ elapsedMilliseconds: 30 }) },
				]);
				yield* TestClock.adjust(300);
				expect(standingOf(room).elapsedMilliseconds).toBe(330);
				yield* rooms.close();
			}),
		);
	});

	it('tells every socket the result when its session is over, prints one line of it, and performs nothing more', async () => {
		const { rooms, sockets } = roomsWith();
		await onTestClock(
			Effect.gen(function* () {
				const room = yield* opening({ rooms, app: written.short });
				yield* TestClock.adjust(10_000);
				expect(standingOf(room)).toMatchObject({ isOver: true, result: [0, 2] });
				expect(sockets.sessionsTold.at(-1)).toEqual([0, AUDIENCE].map((actorIndex) => expect.objectContaining({ actorIndex, result: [0, 2] })));
				expect('sessions' in (sockets.told.at(-1) ?? {})).toBe(true);
				expect(printed).toEqual([expect.stringMatching(new RegExp(`^room ${room.artifact.roomId}: over: 10 ticks, the median .+ and the longest .+, the longest answer of the agent of actor 1 .+ ms$`, 'u'))]);
			}),
		);
	});
});

describe('takeAction', () => {
	it("takes a person's once the ticks have begun, and drops one during the countdown, the audience's, an agent's actor's, one that is none of the app's, and one after the end", async () => {
		const { rooms } = roomsWith();
		await onTestClock(
			Effect.gen(function* () {
				const room = yield* opening({ rooms, app: written.short, actors: [PERSON, PERSON, agentOf(FAILS)] });
				const step = { step: 1 };
				yield* rooms.takeAction({ room, actorIndex: 0, action: step });
				yield* TestClock.adjust(5_000);
				yield* rooms.takeAction({ room, actorIndex: AUDIENCE, action: step });
				yield* rooms.takeAction({ room, actorIndex: 2, action: step });
				yield* rooms.takeAction({ room, actorIndex: 1, action: { step: 9 } });
				yield* rooms.takeAction({ room, actorIndex: 3, action: step });
				yield* TestClock.adjust(60);
				const placeOf = (actorIndex: number) => Effect.runSync(room.session.service.readCurrentView(actorIndex));
				// The agent was asked at the first tick alone.
				expect([0, 1, 2].map(placeOf)).toEqual([0, 0, 1].map((place) => ({ place, drawn: -1 })));
				yield* rooms.takeAction({ room, actorIndex: 0, action: step });
				yield* TestClock.adjust(30);
				expect([placeOf(0), placeOf(1)]).toEqual([1, 0].map((place) => ({ place, drawn: -1 })));
				yield* TestClock.adjust(20_000);
				const over = standingOf(room);
				yield* rooms.takeAction({ room, actorIndex: 0, action: step });
				expect([over.isOver, standingOf(room)]).toEqual([true, over]);
			}),
		);
	});
});

describe('an agent', () => {
	it('that fails is kept in the artifact as frozen and printed once, and the session goes on to its result', async () => {
		const { rooms } = roomsWith();
		await onTestClock(
			Effect.gen(function* () {
				const room = yield* opening({ rooms, actors: [agentOf(FAILS), agentOf(STEPS)] });
				yield* TestClock.adjust(20_000);
				expect(standingOf(room)).toMatchObject({ isOver: true, result: [2, expect.any(Number)] });
				expect((yield* readStart(room.artifact)).frozenAgents).toEqual([{ actorIndex: 0, path: 'states.start.assigns[1].value', message: expect.any(String) }]);
				expect(printed.filter((line) => line.includes('it is frozen'))).toEqual([expect.stringContaining('the agent of actor 0 failed at states.start.assigns[1].value: ')]);
			}),
		);
	});
});

describe('a room that was going on when the devkit stopped', () => {
	it('performs nothing once the rooms are closed, and goes on from its last second when it is opened again, at once, with the same agents frozen', async () => {
		const { rooms } = roomsWith();
		const resumedIn = roomsWith();
		await onTestClock(
			Effect.gen(function* () {
				const room = yield* opening({ rooms, actors: [PERSON, agentOf(FAILS)] });
				yield* TestClock.adjust(5_000 + 1_500);
				yield* rooms.close();
				const stoppedAt = standingOf(room).elapsedMilliseconds;
				yield* TestClock.adjust(3_000);
				expect([stoppedAt, standingOf(room).elapsedMilliseconds]).toEqual([1_530, 1_530]);

				const { artifact } = room;
				const resumed = yield* resumedIn.rooms.roomOf({ artifact, start: yield* readStart(artifact) });
				expect([standingOf(resumed).elapsedMilliseconds, yield* resumedIn.rooms.roomOf({ artifact, start: resumed.start })]).toEqual([990, resumed]);
				yield* TestClock.adjust(0);
				expect(standingOf(resumed).elapsedMilliseconds).toBe(1_020);
				yield* TestClock.adjust(20_000);
				expect([standingOf(resumed).result, printed.filter((line) => line.includes('it is frozen')).length]).toEqual([[0, 2], 1]);
			}),
		);
	});

	it('starts no clock for a session that is over, whose result is read all the same', async () => {
		const { rooms } = roomsWith();
		const openedAgain = roomsWith();
		await onTestClock(
			Effect.gen(function* () {
				const { artifact } = yield* opening({ rooms, app: written.short });
				yield* TestClock.adjust(10_000);
				const room = yield* openedAgain.rooms.roomOf({ artifact, start: yield* readStart(artifact) });
				yield* TestClock.adjust(1_000);
				expect([openedAgain.sockets.told, yield* openedAgain.rooms.readSession({ room, actorIndex: AUDIENCE })]).toEqual([[], expect.objectContaining({ result: [0, 2], millisecondsUntilStart: 0 })]);
			}),
		);
	});
});

describe('the time limits, on the computer\'s clock', () => {
	const timeLimits = { ...ASYNC_TIME_LIMITS, millisecondsForAgentQuestion: 100 };

	/** Resumes a room of `app`, so that its ticks begin at once, and gives it once `isDone` holds. */
	const runUntil = async ({ app, isDone, viewers }: { readonly app: typeof written.lanes; readonly isDone: (room: AsyncRoom) => boolean; readonly viewers?: ReadonlyArray<number> }) => {
		const { rooms, sockets } = roomsWith({ timeLimits, ...(viewers === undefined ? {} : { viewers }) });
		const { artifact, start } = await Effect.runPromise(startAsyncArtifact({ appDirectory: app.appDirectory, artifactDirectory: app.artifactDirectory, appId: APP_ID, actors: [agentOf(STEPS)], sessionSeconds: 10, countdownSeconds: 5 }));
		const room = await Effect.runPromise(rooms.roomOf({ artifact, start }));
		await vi.waitFor(() => expect(isDone(room)).toBe(true), { timeout: 4_000, interval: 10 });
		await Effect.runPromise(rooms.close());
		return { room, sockets };
	};

	it('end the session in failure when a tick passes half a second, telling the sockets that it failed and printing why', async () => {
		const { sockets } = await runUntil({ app: written.slowTick, isDone: (room) => standingOf(room).isOver });
		expect(sockets.sessionsTold.at(-1)?.[0]).toMatchObject({ failed: { elapsedMilliseconds: expect.any(Number) } });
		expect(printed.at(-1)).toMatch(/the session failed, since the tomaton failed: the tick took more than 500 ms: \d+ ticks/u);
	});

	it('leave a session with an agent that passes its time going on, which is printed once', async () => {
		const { room } = await runUntil({ app: written.slowAgent, isDone: (going) => standingOf(going).elapsedMilliseconds >= 900 });
		expect([standingOf(room).isOver, printed.filter((line) => line.includes('it chose nothing')).length]).toEqual([false, 1]);
	});
});
