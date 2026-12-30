/**
 * The controls a finished async session is played back with, under the frame:
 * Play or Pause, a slider over the session's time, and the time beside it,
 * drawn from what the session controller's `useAsyncPlayback` gives. Their
 * words are the devkit's.
 */
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { Slider } from '@astryxdesign/core/Slider';
import { Text } from '@astryxdesign/core/Text';
import type { AsyncPlaybackHandlers, AsyncPlaybackShown } from '@tomatonapp/session-controller';
import { memo, type ReactNode } from 'react';
import { PauseIcon, PlayIcon } from './playback_icons.tsx';

const SECOND_MILLISECONDS = 1000;

/** The session's length and where the playback is in it, in the whole seconds the controls say: at the last second only once it is at the end, but for a session's last tick, which may come a little after its length. */
export const secondsShownOf = ({ positionMilliseconds, endMilliseconds }: Pick<AsyncPlaybackShown, 'positionMilliseconds' | 'endMilliseconds'>): { readonly shownSecond: number; readonly lastSecond: number } => {
	const lastSecond = Math.max(1, Math.round(endMilliseconds / SECOND_MILLISECONDS));
	return { lastSecond, shownSecond: positionMilliseconds >= endMilliseconds ? lastSecond : Math.min(lastSecond, Math.floor(positionMilliseconds / SECOND_MILLISECONDS)) };
};

/** A time of the session in minutes and seconds, `0:12`. */
export const minutesAndSecondsOf = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Play or Pause, with its picture and its word. */
const PlayingButton = ({ isPlaying, onPlay, onPause }: { readonly isPlaying: boolean } & Pick<AsyncPlaybackHandlers, 'onPlay' | 'onPause'>): ReactNode => (
	<Button
		className="control control-togglePlaying"
		label={isPlaying ? 'Pause' : 'Play'}
		icon={<Icon icon={isPlaying ? PauseIcon : PlayIcon} />}
		variant="secondary"
		onClick={isPlaying ? onPause : onPlay}
	/>
);

/** The slider that goes to any second of the session, and the time beside it; `onSeekToSecond` is told the second. */
const TimeSeek = ({ shownSecond, lastSecond, onSeekToSecond }: { readonly shownSecond: number; readonly lastSecond: number; readonly onSeekToSecond: (second: number) => void }): ReactNode => (
	<div className="seek">
		<Slider
			id="time-slider"
			containerClassName="time-slider"
			label="Time in the session"
			isLabelHidden
			valueDisplay="none"
			formatValue={minutesAndSecondsOf}
			min={0}
			max={lastSecond}
			step={1}
			value={shownSecond}
			onChange={onSeekToSecond}
		/>
		<Text className="counter" hasTabularNumbers>
			{`${minutesAndSecondsOf(shownSecond)} / ${minutesAndSecondsOf(lastSecond)}`}
		</Text>
	</div>
);

/** The controls at `shownSecond`, drawn again only when what they show changes, and not with each view of the session. */
const KeptAsyncPlaybackControls = memo(
	({
		shownSecond,
		lastSecond,
		endMilliseconds,
		isPlaying,
		isLoading,
		hasFailedToLoad,
		handlers: { onPlay, onPause, onSeek },
	}: Omit<AsyncPlaybackShown, 'positionMilliseconds'> & { readonly shownSecond: number; readonly lastSecond: number; readonly handlers: AsyncPlaybackHandlers }): ReactNode => (
		<>
			<div className="controls" role="group" aria-label="Playback of the session">
				<PlayingButton isPlaying={isPlaying} onPlay={onPlay} onPause={onPause} />
				<TimeSeek shownSecond={shownSecond} lastSecond={lastSecond} onSeekToSecond={(second) => onSeek(second >= lastSecond ? endMilliseconds : second * SECOND_MILLISECONDS)} />
				{isLoading ? <Text className="playback-loading">Loading…</Text> : null}
			</div>
			{hasFailedToLoad ? <Banner status="warning" title="The session could not be loaded. Press Play to try again." /> : null}
		</>
	),
);

/** The controls of `playback`, which call `handlers`, the same object at each drawing. */
export const AsyncPlaybackControls = ({ playback, handlers }: { readonly playback: AsyncPlaybackShown; readonly handlers: AsyncPlaybackHandlers }): ReactNode => {
	const { positionMilliseconds: _position, ...shown } = playback;
	return <KeptAsyncPlaybackControls {...shown} {...secondsShownOf(playback)} handlers={handlers} />;
};
