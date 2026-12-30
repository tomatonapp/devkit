/** When an async room's ticks are performed, on a test clock: after the countdown, each at a slot of the grid, never two together, until the session is over. */
import { Clock, Duration, Effect, Fiber } from 'effect';
import { TestClock } from 'effect/testing';
import { describe, expect, it } from 'vitest';
import { nextSlotAfter, runTickClock } from '../tick_clock.ts';

/** `clock` with timers that ring `lateBy` milliseconds after their time, or before it when that is less than 0. */
const ringingLate = ({ clock, lateBy }: { readonly clock: Clock.Clock; readonly lateBy: number }): Clock.Clock => ({ ...clock, sleep: (duration) => clock.sleep(Duration.millis(Duration.toMillis(duration) + lateBy)) });

/** Runs the clock of a session of ticks that take `ticks` milliseconds each, the last ending it, with timers that ring `lateBy` milliseconds late, and looks at when each began after `adjusted` milliseconds of the test clock. */
const ticksBegunIn = ({ millisecondsUntilStart = 0, ticks, lateBy = 0, adjusted }: { readonly millisecondsUntilStart?: number; readonly ticks: ReadonlyArray<number>; readonly lateBy?: number; readonly adjusted: number }) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const testClock = yield* Clock.Clock;
			const begunAt: Array<number> = [];
			let atOnce = 0;
			let mostAtOnce = 0;
			const performTick = Effect.gen(function* () {
				atOnce += 1;
				mostAtOnce = Math.max(mostAtOnce, atOnce);
				begunAt.push(yield* Clock.currentTimeMillis);
				yield* testClock.sleep(Duration.millis(ticks[begunAt.length - 1] ?? 0));
				atOnce -= 1;
				return begunAt.length === ticks.length;
			});
			const clock = yield* Effect.forkChild(runTickClock({ millisecondsUntilStart, performTick }).pipe(Effect.provideService(Clock.Clock, ringingLate({ clock: testClock, lateBy }))));
			yield* TestClock.adjust(adjusted);
			const hasEnded = clock.pollUnsafe() !== undefined;
			yield* Fiber.interrupt(clock);
			return { begunAt, mostAtOnce, hasEnded };
		}).pipe(Effect.provide(TestClock.layer())),
	);

describe('nextSlotAfter', () => {
	it('gives the closest slot that has not passed', () => {
		expect([0, 12, 30, 31, 50, 60, 70, 100].map((passed) => nextSlotAfter({ slot: 0, gridStart: 1_000, now: 1_000 + passed }))).toEqual([1, 1, 1, 2, 2, 2, 3, 4]);
	});

	it('never gives the slot of the tick just done, also when its timer rang before its time', () => {
		expect([88, 89.6, 90, 91].map((now) => nextSlotAfter({ slot: 3, gridStart: 0, now }))).toEqual([4, 4, 4, 4]);
	});
});

describe('runTickClock', () => {
	it('performs nothing before the countdown ends, and its first tick then', async () => {
		expect((await ticksBegunIn({ millisecondsUntilStart: 5_000, ticks: [0, 0], adjusted: 4_999 })).begunAt).toEqual([]);
		expect((await ticksBegunIn({ millisecondsUntilStart: 5_000, ticks: [0, 0], adjusted: 5_000 })).begunAt).toEqual([5_000]);
	});

	it('performs a tick every 30 ms from the end of the countdown, and ends with the session', async () => {
		expect(await ticksBegunIn({ millisecondsUntilStart: 5_000, ticks: [0, 10, 29, 0], adjusted: 6_000 })).toEqual({ begunAt: [5_000, 5_030, 5_060, 5_090], mostAtOnce: 1, hasEnded: true });
	});

	it('does not drift when its timers ring late: each tick is as late as its own timer alone', async () => {
		const { begunAt } = await ticksBegunIn({ ticks: Array.from({ length: 1_000 }, () => 5), lateBy: 2, adjusted: 40_000 });
		// The countdown's timer is late too, and the grid starts when it rings.
		expect(begunAt).toEqual([2, ...Array.from({ length: 999 }, (_, index) => 2 + (index + 1) * 30 + 2)]);
	});

	it('performs one tick at each slot when its timers ring before their time', async () => {
		const { begunAt } = await ticksBegunIn({ millisecondsUntilStart: 1, ticks: [0, 0, 0, 0], lateBy: -1, adjusted: 1_000 });
		expect(begunAt).toEqual([0, 29, 59, 89]);
	});

	it('skips each slot that passed while a tick was at work, never performs two together, and catches nothing up', async () => {
		expect(await ticksBegunIn({ ticks: [50, 0, 0], adjusted: 1_000 })).toEqual({ begunAt: [0, 60, 90], mostAtOnce: 1, hasEnded: true });
		expect(await ticksBegunIn({ ticks: [70, 0, 0], adjusted: 1_000 })).toEqual({ begunAt: [0, 90, 120], mostAtOnce: 1, hasEnded: true });
	});

	it('performs a tick at every second slot when each takes more than 30 ms', async () => {
		expect((await ticksBegunIn({ ticks: [40, 31, 59, 60, 35], adjusted: 1_000 })).begunAt).toEqual([0, 60, 120, 180, 240]);
	});

	it('goes on for as long as the session does', async () => {
		expect((await ticksBegunIn({ ticks: Array.from({ length: 100 }, () => 0), adjusted: 300 })).hasEnded).toBe(false);
	});
});
