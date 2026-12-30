/**
 * The controls under the frame, which the room page draws from what
 * the session controller's hook gives: the buttons, the slider with its
 * counter, the choice of the interval between views, the sound, the page's
 * choice of locale, and room for what else the page puts there. Their words are
 * the devkit's: an app submits none of them. Their pictures are the theme's,
 * and the devkit's own where the theme has none (`playback_icons.tsx`).
 * Their classes and ids (`control-first`, `#view-slider`, `.counter` and the
 * rest) are what a browser check finds them by.
 */
import { Button } from '@astryxdesign/core/Button';
import { Icon, type IconName } from '@astryxdesign/core/Icon';
import { Selector } from '@astryxdesign/core/Selector';
import { Slider } from '@astryxdesign/core/Slider';
import { Text } from '@astryxdesign/core/Text';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import {
	type ControlHandlers,
	counterInWords,
	intervalChoicesOf,
	isAtFirst,
	isAtLatest,
	isMoving,
	type SessionControllerValues,
	type Playback,
	type PlaybackCommand,
} from '@tomatonapp/session-controller';
import type { ReactNode } from 'react';
import { PauseIcon, PlayIcon, SoundOffIcon, SoundOnIcon } from './playback_icons.tsx';
import { isRoomPageLocale, ROOM_PAGE_LOCALES, type RoomPageLocale } from './room_locale.ts';

/** A button that asks for `command`: the theme's `icon`, named `label`; marked idle when it would do nothing now (`isIdle`), and still in the tab order, so it keeps the focus. */
const CommandButton = ({
	command,
	icon,
	label,
	isIdle,
	onCommand,
}: {
	readonly command: PlaybackCommand;
	readonly icon: IconName;
	readonly label: string;
	readonly isIdle: boolean;
	readonly onCommand: ControlHandlers['onCommand'];
}): ReactNode => (
	<Button
		className={`control control-${command}`}
		label={label}
		icon={<Icon icon={icon} />}
		isIconOnly
		tooltip={label}
		variant="ghost"
		aria-disabled={isIdle}
		onClick={() => onCommand(command)}
	/>
);

/** Play or Pause, with its picture and its word, since it is the button most used. */
const PlayingButton = ({ playback, onCommand }: { readonly playback: Playback; readonly onCommand: ControlHandlers['onCommand'] }): ReactNode => {
	const isPlaying = isMoving(playback);
	return (
		<Button
			className="control control-togglePlaying"
			label={isPlaying ? 'Pause' : 'Play'}
			icon={<Icon icon={isPlaying ? PauseIcon : PlayIcon} />}
			variant="secondary"
			onClick={() => onCommand('togglePlaying')}
		/>
	);
};

/** The buttons: First, Previous, Play or Pause, Next and Latest. */
const CommandButtons = ({ playback, onCommand }: { readonly playback: Playback; readonly onCommand: ControlHandlers['onCommand'] }): ReactNode => (
	<div className="buttons">
		<CommandButton command="first" icon="chevronsLeft" label="First" isIdle={isAtFirst(playback)} onCommand={onCommand} />
		<CommandButton command="previous" icon="chevronLeft" label="Previous" isIdle={isAtFirst(playback)} onCommand={onCommand} />
		<PlayingButton playback={playback} onCommand={onCommand} />
		<CommandButton command="next" icon="chevronRight" label="Next" isIdle={isAtLatest(playback)} onCommand={onCommand} />
		<CommandButton command="last" icon="chevronsRight" label="Latest" isIdle={isAtLatest(playback)} onCommand={onCommand} />
	</div>
);

/** The slider that goes to any view, and the counter beside it. */
const Seek = ({ playback, onSeek }: { readonly playback: Playback; readonly onSeek: ControlHandlers['onSeek'] }): ReactNode => (
	<div className="seek">
		<Slider
			id="view-slider"
			containerClassName="view-slider"
			label="View"
			isLabelHidden
			valueDisplay="none"
			min={0}
			max={Math.max(0, playback.viewCount - 1)}
			step={1}
			value={Math.max(0, playback.shownIndex)}
			isDisabled={playback.viewCount === 0}
			onChange={onSeek}
		/>
		<Text className="counter" hasTabularNumbers>
			{counterInWords(playback)}
		</Text>
	</div>
);

/** The choice of the interval between two views while playing. */
const IntervalChoice = ({ secondsBetweenViews, onInterval }: { readonly secondsBetweenViews: number; readonly onInterval: ControlHandlers['onInterval'] }): ReactNode => (
	<Selector
		id="interval"
		containerClassName="interval"
		label="Interval between views"
		isLabelHidden
		options={intervalChoicesOf(secondsBetweenViews).map((seconds) => ({ value: String(seconds), label: `${seconds} s between views` }))}
		value={String(secondsBetweenViews)}
		onChange={(chosen) => onInterval(Number(chosen))}
	/>
);

/** The button that turns the sound on and off. */
export const SoundSwitch = ({ isSoundOn, onSoundSwitch }: { readonly isSoundOn: boolean; readonly onSoundSwitch: () => void }): ReactNode => (
	<ToggleButton
		className="control control-sound"
		label="Sound"
		icon={<Icon icon={SoundOffIcon} />}
		pressedIcon={<Icon icon={SoundOnIcon} />}
		isPressed={isSoundOn}
		onPressedChange={() => onSoundSwitch()}
	/>
);

/** The choice of the person's locale, among those the room page offers, whatever locales the app has. */
export const LocaleChoice = ({ locale, onLocale }: { readonly locale: RoomPageLocale; readonly onLocale: (locale: RoomPageLocale) => void }): ReactNode => (
	<Selector
		id="locale"
		containerClassName="locale"
		label="Language"
		isLabelHidden
		options={ROOM_PAGE_LOCALES.map((one) => ({ value: one }))}
		value={locale}
		onChange={(chosen) => {
			if (isRoomPageLocale(chosen)) {
				onLocale(chosen);
			}
		}}
	/>
);

/** The controls of the playback, with sound on or off, the choice of `locale`, which `onLocale` is told, and `children` after them. */
export const SessionControls = ({
	playback,
	isSoundOn,
	controlHandlers,
	locale,
	onLocale,
	children,
}: Pick<SessionControllerValues, 'playback' | 'isSoundOn' | 'controlHandlers'> & {
	readonly locale: RoomPageLocale;
	readonly onLocale: (locale: RoomPageLocale) => void;
	readonly children?: ReactNode;
}): ReactNode => (
	<div className="controls" role="group" aria-label="Views of the session">
		<CommandButtons playback={playback} onCommand={controlHandlers.onCommand} />
		<Seek playback={playback} onSeek={controlHandlers.onSeek} />
		<IntervalChoice secondsBetweenViews={playback.secondsBetweenViews} onInterval={controlHandlers.onInterval} />
		<SoundSwitch isSoundOn={isSoundOn} onSoundSwitch={controlHandlers.onSoundSwitch} />
		<LocaleChoice locale={locale} onLocale={onLocale} />
		{children}
	</div>
);
