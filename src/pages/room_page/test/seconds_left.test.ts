/** The seconds left of an async room's session, counted on the page's own clock, which is vitest's here. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawHook } from '../../test/draw_hook.ts';
import { secondsLeftOf, useSecondsLeft } from '../seconds_left.ts';

describe('secondsLeftOf', () => {
	it('is 1 through the last second, and 0 once the length has passed, however long ago', () => {
		const leftAfter = (millisecondsSinceTold: number) => secondsLeftOf({ elapsedMilliseconds: 8_000, sessionMilliseconds: 10_000, millisecondsSinceTold });
		expect([0, 1, 1_000, 1_999, 2_000, 9_000].map(leftAfter)).toEqual([2, 2, 1, 1, 0, 0]);
	});
});

describe('useSecondsLeft', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('is none before the room has told its time, stands while nothing goes on, goes down while the session does, and starts again from each time told', async () => {
		const told = { elapsedMilliseconds: 0, sessionMilliseconds: 10_000 };
		const page = await drawHook({ useHook: useSecondsLeft, props: { elapsedMilliseconds: undefined, sessionMilliseconds: undefined, isGoingOn: true } as Parameters<typeof useSecondsLeft>[0] });
		expect(page.valueNow()).toBeUndefined();
		await page.drawWith({ ...told, isGoingOn: false });
		await page.pass(3_000);
		expect(page.valueNow()).toBe(10);
		await page.drawWith({ ...told, isGoingOn: true });
		await page.pass(3_100);
		expect(page.valueNow()).toBe(7);
		await page.drawWith({ ...told, elapsedMilliseconds: 2_010, isGoingOn: true });
		expect(page.valueNow()).toBe(8);
		await page.drawWith({ ...told, elapsedMilliseconds: 6_000, isGoingOn: false });
		await page.pass(3_000);
		expect(page.valueNow()).toBe(4);
		await page.remove();
		expect(vi.getTimerCount()).toBe(0);
	});
});
