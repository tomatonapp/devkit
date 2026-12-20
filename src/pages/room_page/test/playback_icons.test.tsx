/** The controls' own icons, rendered to HTML in Node, alone and inside Astryx's `Icon`. */
import { Icon } from '@astryxdesign/core/Icon';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PauseIcon, PlayIcon, SoundOffIcon, SoundOnIcon } from '../playback_icons.tsx';

const ICONS = { PlayIcon, PauseIcon, SoundOnIcon, SoundOffIcon };

describe('the playback icons', () => {
	it("are each drawn on the theme's grid, with round strokes in the colour of the text", () => {
		for (const PlaybackIcon of Object.values(ICONS)) {
			const html = renderToString(<PlaybackIcon />);
			expect(html).toMatch(/^<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">/u);
		}
	});

	it('are each a picture of their own', () => {
		const pictures = Object.values(ICONS).map((PlaybackIcon) => renderToString(<PlaybackIcon />));
		expect(new Set(pictures).size).toBe(pictures.length);
	});

	it("take what Astryx's Icon gives an SVG: its class, and hidden from a screen reader unless labelled", () => {
		const html = renderToString(<Icon icon={PlayIcon} className="given" />);
		expect(html).toMatch(/^<svg [^>]*aria-hidden="true"/u);
		expect(html).toMatch(/^<svg [^>]*class="[^"]*given[^"]*"/u);
		expect(renderToString(<Icon icon={SoundOnIcon} label="Sound on" />)).toMatch(/^<svg [^>]*role="img"[^>]*aria-label="Sound on"/u);
	});
});
