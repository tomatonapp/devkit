/** How long an async room may be counted down to. */
import { expect, it } from 'vitest';
import { COUNTDOWN_SECONDS } from '../countdown.ts';

it('is from 5 to 60 seconds, and 5 when nothing is asked for', () => {
	expect(COUNTDOWN_SECONDS).toEqual({ min: 5, max: 60, whenNotGiven: 5 });
});
