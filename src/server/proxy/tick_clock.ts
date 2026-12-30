/** The clock of an async room: when each tick of its session is performed. What a tick does is not its to know. */
import { TICK_MILLISECONDS } from '@tomatonapp/session-service';
import { Clock, Effect } from 'effect';

/**
 * The slot of the tick after the one at `slot`, whose work was done at `now`:
 * the closest on the grid that began at `gridStart` that has not passed. It is
 * never `slot` again, since a timer may ring a little before its time.
 */
export const nextSlotAfter = ({ slot, gridStart, now }: { readonly slot: number; readonly gridStart: number; readonly now: number }): number => Math.max(slot + 1, Math.ceil((now - gridStart) / TICK_MILLISECONDS));

/** The time now, in milliseconds of a clock that only goes forward, so that a computer whose time is set back does not hold up a session. */
const readMilliseconds: Effect.Effect<number> = Clock.monotonicTimeNanos.pipe(Effect.map((nanoseconds) => Number(nanoseconds) / 1_000_000));

/**
 * Waits for `millisecondsUntilStart`, then performs a tick again and again
 * until `performTick`, which performs the next one and gives whether the
 * session is over, says that it is. Each begins at a slot of the grid, which
 * is the time the first was due and every `TICK_MILLISECONDS` after it. A slot
 * that passes while a tick is at work is skipped, so that nothing is caught up
 * and no two ticks are ever performed together.
 */
export const runTickClock = <Failure>({ millisecondsUntilStart, performTick }: { readonly millisecondsUntilStart: number; readonly performTick: Effect.Effect<boolean, Failure> }): Effect.Effect<void, Failure> =>
	Effect.gen(function* () {
		yield* Effect.sleep(millisecondsUntilStart);
		const gridStart = yield* readMilliseconds;
		let slot = 0;
		while (!(yield* performTick)) {
			const now = yield* readMilliseconds;
			slot = nextSlotAfter({ slot, gridStart, now });
			yield* Effect.sleep(Math.max(0, gridStart + slot * TICK_MILLISECONDS - now));
		}
	});
