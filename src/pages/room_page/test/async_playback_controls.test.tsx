/** The controls a finished async session is played back with, rendered to HTML in Node: Play or Pause, the slider over the session's time with the time beside it, and what is said while it loads and when it could not be loaded. */
import type { AsyncPlaybackShown } from '@tomatonapp/session-controller';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AsyncPlaybackControls, minutesAndSecondsOf, secondsShownOf } from '../async_playback_controls.tsx';

/** What each slider drawn was handed. */
const sliders = vi.hoisted((): Array<{ readonly onChange: (value: number) => void }> => []);

vi.mock('@astryxdesign/core/Slider', async (importOriginal) => {
	const original = await importOriginal<typeof import('@astryxdesign/core/Slider')>();
	return {
		...original,
		Slider: (props: Parameters<typeof original.Slider>[0]) => {
			sliders.push(props as { readonly onChange: (value: number) => void });
			return <original.Slider {...props} />;
		},
	};
});

const NOT_LOADED = 'The session could not be loaded. Press Play to try again.';

const PAUSED: AsyncPlaybackShown = { positionMilliseconds: 12_990, endMilliseconds: 30_000, isPlaying: false, isLoading: false, hasFailedToLoad: false };

/** The controls as HTML, paused in second 12 of 30 but for `changes`, telling `onSeek` where they go. */
const htmlOf = ({ changes = {}, onSeek = () => undefined }: { readonly changes?: Partial<AsyncPlaybackShown>; readonly onSeek?: (positionMilliseconds: number) => void } = {}): string =>
	renderToStaticMarkup(<AsyncPlaybackControls playback={{ ...PAUSED, ...changes }} handlers={{ onPlay: () => undefined, onPause: () => undefined, onSeek }} />);

describe('AsyncPlaybackControls', () => {
	it('has Play, the slider over the session in whole seconds, and the time of its length, named for what they are', () => {
		const html = htmlOf();
		expect(html).toMatch(/<div class="controls" role="group" aria-label="Playback of the session">/u);
		expect(html).toMatch(/control-togglePlaying"[^>]*>.*?>Play<\/span>/u);
		expect(html).toMatch(/<div id="time-slider" role="slider" [^>]*aria-valuemin="0" aria-valuemax="30" aria-valuenow="12"/u);
		expect(html).toContain('aria-valuetext="0:12"');
		expect(html).toMatch(/class="[^"]* counter"[^>]*>0:12 \/ 0:30<\/span>/u);
		expect([html.includes('Loading…'), html.includes(NOT_LOADED)]).toEqual([false, false]);
	});

	it('says Pause while it plays, that it loads, and that the session could not be loaded', () => {
		expect(htmlOf({ changes: { isPlaying: true } })).toMatch(/control-togglePlaying"[^>]*>.*?>Pause<\/span>/u);
		expect(htmlOf({ changes: { isLoading: true } })).toContain('Loading…');
		expect(htmlOf({ changes: { hasFailedToLoad: true } })).toContain(NOT_LOADED);
	});

	it('goes to the second the slider is moved to, and at its last to the very end', () => {
		const sought: Array<number> = [];
		htmlOf({ changes: { endMilliseconds: 30_020 }, onSeek: (positionMilliseconds) => sought.push(positionMilliseconds) });
		const slider = sliders.at(-1);
		slider?.onChange(7);
		slider?.onChange(30);
		expect(sought).toEqual([7000, 30_020]);
	});
});

describe('secondsShownOf', () => {
	it('is the last second at the end, whatever fraction the session ended at, and one at least', () => {
		expect([0, 9990, 10_010, 10_020].map((positionMilliseconds) => secondsShownOf({ positionMilliseconds, endMilliseconds: 10_020 }).shownSecond)).toEqual([0, 9, 10, 10]);
		expect(secondsShownOf({ positionMilliseconds: 0, endMilliseconds: 10_020 }).lastSecond).toBe(10);
		expect(secondsShownOf({ positionMilliseconds: 12_000, endMilliseconds: 12_600 })).toEqual({ shownSecond: 12, lastSecond: 13 });
		expect(secondsShownOf({ positionMilliseconds: 300, endMilliseconds: 300 })).toEqual({ shownSecond: 1, lastSecond: 1 });
	});
});

describe('minutesAndSecondsOf', () => {
	it.each([
		[0, '0:00'],
		[9, '0:09'],
		[60, '1:00'],
		[119, '1:59'],
	])('writes %i seconds as %s', (seconds, written) => {
		expect(minutesAndSecondsOf(seconds)).toBe(written);
	});
});
