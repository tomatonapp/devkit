/** A config in words: the app's own, and the devkit's for on and off. */
import { describe, expect, it } from 'vitest';
import { fieldInWords, valueInWords } from '../config_words.ts';

const NAMES = { audience: { name: 'The audience sees', values: { everyone: 'Everyone' } }, handSize: { name: 'Cards in a hand' } };

describe('fieldInWords', () => {
	it("is the app's name for the field, and the field's own where the app has none", () => {
		expect(['audience', 'gone'].map((name) => fieldInWords({ names: NAMES, name }))).toEqual(['The audience sees', 'gone']);
	});
});

describe('valueInWords', () => {
	it('is on or off, a number, or the name of the value chosen, its own where the app has none', () => {
		expect([true, false].map((value) => valueInWords({ names: NAMES, name: 'answering', value }))).toEqual(['On', 'Off']);
		expect(valueInWords({ names: NAMES, name: 'handSize', value: 7 })).toBe('7');
		expect(['everyone', 'nobody'].map((value) => valueInWords({ names: NAMES, name: 'audience', value }))).toEqual(['Everyone', 'nobody']);
	});
});
