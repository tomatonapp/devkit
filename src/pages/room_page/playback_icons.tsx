/**
 * The pictures of the controls the theme has no icon for: playing, pausing,
 * and sound on and off. Each is drawn as the theme's own are (a 24 by 24
 * grid, round strokes 2 wide, in the colour of the text), and Astryx's
 * `Icon` sizes and colours it as it does those.
 */
import type { ReactNode, SVGProps } from 'react';

/** An icon of `children` on the theme's grid, taking whatever `Icon` gives an SVG (its size, colour and what it says to a screen reader). */
const PlaybackIcon = ({ children, ...props }: SVGProps<SVGSVGElement>): ReactNode => (
	<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...props}>
		{children}
	</svg>
);

/** Play: a triangle pointing on. */
export const PlayIcon = (props: SVGProps<SVGSVGElement>): ReactNode => (
	<PlaybackIcon {...props}>
		<path d="M7 4.5v15l12-7.5z" />
	</PlaybackIcon>
);

/** Pause: two bars. */
export const PauseIcon = (props: SVGProps<SVGSVGElement>): ReactNode => (
	<PlaybackIcon {...props}>
		<rect x="6" y="5" width="4" height="14" rx="1" />
		<rect x="14" y="5" width="4" height="14" rx="1" />
	</PlaybackIcon>
);

/** The speaker both sound icons share. */
const SPEAKER = <path d="M11 5 6 9H3v6h3l5 4z" />;

/** Sound on: the speaker, with two waves. */
export const SoundOnIcon = (props: SVGProps<SVGSVGElement>): ReactNode => (
	<PlaybackIcon {...props}>
		{SPEAKER}
		<path d="M15.5 8.5a5 5 0 0 1 0 7" />
		<path d="M18.5 5.5a9 9 0 0 1 0 13" />
	</PlaybackIcon>
);

/** Sound off: the speaker, crossed out. */
export const SoundOffIcon = (props: SVGProps<SVGSVGElement>): ReactNode => (
	<PlaybackIcon {...props}>
		{SPEAKER}
		<path d="m16 9 6 6" />
		<path d="m22 9-6 6" />
	</PlaybackIcon>
);
