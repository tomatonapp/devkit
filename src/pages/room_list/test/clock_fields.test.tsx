/** The fields of an async app's form: what they open with, what is sent for them, and how they are drawn. */
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ReadableApp } from '../../../shared/room_list_data.ts';
import { ClockFields, clockSentOf, firstClockOf } from '../clock_fields.tsx';

const APP = { title: 'Lanes', minActors: 1, maxActors: 4, agents: [], config: { fields: [], defaultConfig: {} }, configNames: { localeDirectories: { 'en-US': 'en' }, defaultLocaleDirectory: 'en', directories: {} } };

describe('firstClockOf', () => {
	it("is an async app's longest session and a countdown of 5 seconds, and none for a sync app", () => {
		expect(firstClockOf({ ...APP, type: 'async', sessionSeconds: { min: 10, max: 20 } } satisfies ReadableApp)).toEqual({ sessionSeconds: '20', countdownSeconds: '5' });
		expect(firstClockOf({ ...APP, type: 'sync' } satisfies ReadableApp)).toBeUndefined();
	});
});

describe('clockSentOf', () => {
	it('is each as a number where it is written as one, and the text typed otherwise, for the proxy to refuse', () => {
		expect(clockSentOf({ sessionSeconds: ' 12 ', countdownSeconds: '5' })).toEqual({ sessionSeconds: 12, countdownSeconds: 5 });
		expect(clockSentOf({ sessionSeconds: '1.5', countdownSeconds: '' })).toEqual({ sessionSeconds: '1.5', countdownSeconds: '' });
	});
});

describe('ClockFields', () => {
	const htmlOf = (sessionSeconds: { readonly min: number; readonly max: number }): string =>
		renderToString(
			<Theme theme={neutralTheme}>
				<ClockFields sessionSeconds={sessionSeconds} clock={{ sessionSeconds: '15', countdownSeconds: '6' }} onChange={() => undefined} />
			</Theme>,
		);

	it("ask for a length between the app's two numbers and a countdown from 5 to 60 seconds", () => {
		const html = htmlOf({ min: 10, max: 20 });
		expect(html).toMatch(/<input [^>]*id="session-seconds" [^>]*value="15"/u);
		expect(html).toMatch(/<input [^>]*id="countdown-seconds" [^>]*value="6"/u);
		expect([html.includes('from 10 to 20'), html.includes('from 5 to 60')]).toEqual([true, true]);
	});

	it('say the length, and ask for none, where the app has one alone', () => {
		const html = htmlOf({ min: 20, max: 20 });
		expect(html).toMatch(/<p [^>]*id="session-seconds"[^>]*>A session lasts 20 seconds<\/p>/u);
		expect(html).not.toMatch(/<input [^>]*id="session-seconds"/u);
	});
});
