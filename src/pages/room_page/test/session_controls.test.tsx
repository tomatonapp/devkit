/** The controls under the frame, rendered to HTML in Node under Astryx's theme, at playbacks made with the session controller's own changes. */
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { type ControlHandlers, DEFAULT_SECONDS_BETWEEN_VIEWS, makePlayback, type Playback, type PlaybackChange, playbackAfter } from '@tomatonapp/session-controller';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SessionControls } from '../session_controls.tsx';
import type { RoomPageLocale } from '../room_locale.ts';

/** Handlers that do nothing: the HTML is all a test reads. */
const HANDLERS: ControlHandlers = { onCommand: () => undefined, onSeek: () => undefined, onInterval: () => undefined, onSoundSwitch: () => undefined };

/** The playback after `changes`, each at time 0, from one just made. */
const playbackOf = (changes: ReadonlyArray<PlaybackChange>): Playback =>
	changes.reduce((playback, change) => playbackAfter({ playback, change, now: 0 }).playback, makePlayback(DEFAULT_SECONDS_BETWEEN_VIEWS));

/** A session of five views, over, at its latest, so paused. */
const AT_LATEST = playbackOf([{ kind: 'sessionReceived', viewCount: 5, isOver: true }]);

/** The same session at its first view. */
const AT_FIRST = playbackOf([
	{ kind: 'sessionReceived', viewCount: 5, isOver: true },
	{ kind: 'command', command: 'first' },
]);

/** The controls of `playback` as HTML, sound off, with `locale` chosen, and with `children` after them. */
const htmlOf = ({ playback, locale = 'en-US', isSoundOn = false }: { readonly playback: Playback; readonly locale?: RoomPageLocale; readonly isSoundOn?: boolean }): string =>
	renderToString(
		<Theme theme={neutralTheme}>
			<SessionControls playback={playback} isSoundOn={isSoundOn} controlHandlers={HANDLERS} locale={locale} onLocale={() => undefined}>
				<span id="after">after</span>
			</SessionControls>
		</Theme>,
	);

/** The opening tag of the button whose classes end with `control-<command>`. */
const buttonOf = ({ html, command }: { readonly html: string; readonly command: string }): string => html.match(new RegExp(`<button [^>]*class="[^"]* control control-${command}"[^>]*>`, 'u'))?.[0] ?? '';

/** The whole of the button whose classes end with `control-<command>`, its content included. */
const wholeButtonOf = ({ html, command }: { readonly html: string; readonly command: string }): string =>
	html.match(new RegExp(`<button [^>]*class="[^"]* control control-${command}"[^>]*>.*?</button>`, 'u'))?.[0] ?? '';

/** The picture a button holds: its icon's SVG, or nothing. */
const iconOf = (button: string): string => button.match(/<svg [^>]*>.*?<\/svg>/u)?.[0] ?? '';

/** The session of five views while it is followed, so moving. */
const FOLLOWING = playbackOf([{ kind: 'sessionReceived', viewCount: 5, isOver: false }]);

describe('SessionControls', () => {
	it("names each button, the ones with the theme's icons by their labels, and says Play while paused, with its picture", () => {
		const html = htmlOf({ playback: AT_LATEST });
		expect(['first', 'previous', 'next', 'last'].map((command) => buttonOf({ html, command }).match(/aria-label="([^"]*)"/u)?.[1])).toEqual(['First', 'Previous', 'Next', 'Latest']);
		const playing = wholeButtonOf({ html, command: 'togglePlaying' });
		expect(playing).toMatch(/<span dir="ltr"[^>]*>Play<\/span>/u);
		expect(iconOf(playing)).toMatch(/^<svg /u);
	});

	it('marks Next and Latest idle at the latest view, and First and Previous at the first, without taking them out of the tab order', () => {
		const atLatest = htmlOf({ playback: AT_LATEST });
		const atFirst = htmlOf({ playback: AT_FIRST });
		const idle = (html: string): ReadonlyArray<string> => ['first', 'previous', 'next', 'last'].filter((command) => buttonOf({ html, command }).includes('aria-disabled="true"'));
		expect(idle(atLatest)).toEqual(['next', 'last']);
		expect(idle(atFirst)).toEqual(['first', 'previous']);
		expect(atLatest).not.toMatch(/<button [^>]*control-[a-z]+"[^>]* disabled=""/u);
	});

	it('says Pause while following, with a picture of its own', () => {
		const pausing = wholeButtonOf({ html: htmlOf({ playback: FOLLOWING }), command: 'togglePlaying' });
		const playing = wholeButtonOf({ html: htmlOf({ playback: AT_LATEST }), command: 'togglePlaying' });
		expect(pausing).toMatch(/<span dir="ltr"[^>]*>Pause<\/span>/u);
		expect(iconOf(pausing)).toMatch(/^<svg /u);
		expect(iconOf(pausing)).not.toEqual(iconOf(playing));
	});

	it('has a slider of the views, at the one shown, and the counter beside it', () => {
		const html = htmlOf({ playback: AT_FIRST });
		expect(html).toMatch(/<div id="view-slider" role="slider" [^>]*aria-valuemin="0" aria-valuemax="4" aria-valuenow="0"/u);
		expect(html).toMatch(/class="[^"]* counter"[^>]*>View 1 of 5<\/span>/u);
	});

	it('disables the slider and says so in the counter while there is no view', () => {
		const html = htmlOf({ playback: makePlayback(DEFAULT_SECONDS_BETWEEN_VIEWS) });
		expect(html).toMatch(/<div id="view-slider" role="slider" [^>]*aria-disabled="true"/u);
		expect(html).toContain('No view yet</span>');
	});

	it('offers the interval chosen, and the sound, pressed while it is on, with a picture for each', () => {
		expect(htmlOf({ playback: AT_LATEST })).toMatch(/<button id="interval" [^>]*role="combobox"[^>]*><span [^>]*>1 s between views<\/span>/u);
		const soundOff = wholeButtonOf({ html: htmlOf({ playback: AT_LATEST }), command: 'sound' });
		const soundOn = wholeButtonOf({ html: htmlOf({ playback: AT_LATEST, isSoundOn: true }), command: 'sound' });
		expect(soundOff).toContain('aria-pressed="false"');
		expect(soundOn).toContain('aria-pressed="true"');
		expect(iconOf(soundOff)).toMatch(/^<svg /u);
		expect(iconOf(soundOn)).not.toEqual(iconOf(soundOff));
	});

	it('offers a choice of locale, the one chosen shown, and puts what it is given after the controls', () => {
		expect(htmlOf({ playback: AT_LATEST })).toMatch(/<button id="locale" [^>]*role="combobox"[^>]*><span [^>]*>en-US<\/span>/u);
		const html = htmlOf({ playback: AT_LATEST, locale: 'ja-JP' });
		expect(html).toMatch(/<button id="locale" [^>]*role="combobox"[^>]*><span [^>]*>ja-JP<\/span>/u);
		expect(html.indexOf('id="locale"')).toBeLessThan(html.indexOf('<span id="after">after</span>'));
	});
});
