/**
 * The devkit's room page of an async app, as React, as `room_page_view.tsx` is
 * a sync one's: the same bar, frame and description, with the countdown over
 * the frame until the first tick. A session that goes on by the clock is shown
 * as it goes on, with no playback until it is over, and played back once it is
 * (`async_playback_controls.tsx`). Its socket carries the person's actions
 * too.
 *
 * The page is drawn again with each view, up to 33 times a second, so the bar,
 * the controls and the description, which most views leave as they were, are
 * kept as they were drawn.
 */
import './room_page.css';
import { Banner } from '@astryxdesign/core/Banner';
import {
	type AsyncPlaybackShown,
	type AsyncPlaybackValues,
	type AsyncSessionControllerValues,
	AsyncSessionFrame,
	asyncSocketRoomConnectionOf,
	useAsyncPlayback,
	useAsyncSessionController,
} from '@tomatonapp/session-controller';
import { Effect, type Layer } from 'effect';
import type { HttpClient } from 'effect/http';
import { memo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { roomSocketAddressOf } from '../../shared/api_addresses.ts';
import type { AsyncRoomPageData } from '../../shared/room_page_data.ts';
import { asyncStandingInWords } from '../../shared/standing.ts';
import { requestRoomSeconds } from '../page_data_request.ts';
import { AsyncPlaybackControls } from './async_playback_controls.tsx';
import { ConfigButton } from './config_drawer.tsx';
import { DescriptionButton, DescriptionDrawer, descriptionOf } from './description/description_drawer.tsx';
import { RoomBar } from './room_bar.tsx';
import { type RoomPageLocale, roomWordsOf, useRoomPageLocale } from './room_locale.ts';
import { FRAME_SILENT_SENTENCE } from './room_page_view.tsx';
import { useSecondsLeft } from './seconds_left.ts';
import { LocaleChoice, SoundSwitch } from './session_controls.tsx';
import { ROOM_PAGE_DATA_ID } from './shown_actor.ts';

const Bar = memo(RoomBar);

/** The number of the countdown, over the frame; nothing once the ticks have begun. */
export const Countdown = ({ seconds }: { readonly seconds: number | undefined }): ReactNode =>
	seconds === undefined ? null : (
		<div className="countdown" role="timer" aria-label="Seconds until the session starts">
			{seconds}
		</div>
	);

/** Under the frame: sound on or off, the choice of locale, what was chosen for the session, and the description of the locale shown, with its button. */
const AsyncRoomControls = memo(
	({
		data,
		isSoundOn,
		onSoundSwitch,
		locale,
		onLocale,
	}: {
		readonly data: AsyncRoomPageData;
		readonly isSoundOn: boolean;
		readonly onSoundSwitch: () => void;
		readonly locale: RoomPageLocale;
		readonly onLocale: (locale: RoomPageLocale) => void;
	}): ReactNode => {
		const [isDescriptionOpen, setDescriptionOpen] = useState(false);
		const description = descriptionOf({ app: data.app, locale });
		const hasDescription = description.trim() !== '';
		return (
			<>
				<div className="controls" role="group" aria-label="The room">
					<SoundSwitch isSoundOn={isSoundOn} onSoundSwitch={onSoundSwitch} />
					<LocaleChoice locale={locale} onLocale={onLocale} />
					<ConfigButton data={data} locale={locale} />
					{hasDescription ? <DescriptionButton isOpen={isDescriptionOpen} onOpenChange={setDescriptionOpen} /> : null}
				</div>
				{hasDescription ? <DescriptionDrawer description={description} picturesAddress={data.picturesAddress} isOpen={isDescriptionOpen} onOpenChange={setDescriptionOpen} /> : null}
			</>
		);
	},
);

/** `react`, called through a function that stays the same from one drawing to the next. */
const useSameFunction = (react: () => void): (() => void) => {
	const latest = useRef(react);
	useEffect(() => {
		latest.current = react;
	});
	return useCallback(() => latest.current(), []);
};

/** Whether the clock of what is shown goes on: the session's own, or that of its playback (`playback`), once there is one. */
export const isClockGoingOn = (playback: AsyncPlaybackShown | undefined): boolean => playback === undefined || (playback.isPlaying && !playback.isLoading);

/** Where the session, or its `playback`, stands, in words, as the hook's `values` say it now, with the seconds left counted on; '' before the room has told of it. */
const useStanding = ({ values, playback, names }: { readonly values: AsyncSessionControllerValues; readonly playback: AsyncPlaybackShown | undefined; readonly names: ReadonlyArray<string> }): string => {
	const { countdownSeconds, elapsedMilliseconds, sessionMilliseconds, result, hasFailed } = values;
	const isGoingOn = countdownSeconds === undefined && result === undefined && !hasFailed && isClockGoingOn(playback);
	const secondsLeft = useSecondsLeft({ elapsedMilliseconds, sessionMilliseconds, isGoingOn });
	return secondsLeft === undefined ? '' : asyncStandingInWords({ names, countdownSeconds, secondsLeft, result, hasFailed });
};

/** What a room is followed and played back by: the room's data, the viewer whose views are shown, the host the room is on, and the HTTP client it is asked by. */
type RoomPlaybackProps = { readonly data: AsyncRoomPageData; readonly shown: number; readonly pageOrigin: string; readonly httpClientLayer: Layer.Layer<HttpClient.HttpClient> };

/** The room's session for the viewer `shown`, over their socket, and played back once it is over, from the seconds the server gives; `onSocketOpen` is told whether the socket is open. */
const useRoomPlayback = ({
	data: { roomId },
	shown,
	pageOrigin,
	httpClientLayer,
	onSocketOpen,
}: RoomPlaybackProps & { readonly onSocketOpen: (isOpen: boolean) => void }): AsyncPlaybackValues => {
	const connection = useMemo(() => asyncSocketRoomConnectionOf({ address: roomSocketAddressOf({ pageOrigin, roomId, actorIndex: shown }), onSocketOpen }), [roomId, shown, pageOrigin, onSocketOpen]);
	return useAsyncPlayback({
		connection,
		readSeconds: (from) => Effect.runPromise(requestRoomSeconds({ pageOrigin, roomId, actorIndex: shown, from }).pipe(Effect.provide(httpClientLayer))),
	});
};

/** The page of an async room: the bar, and the room for the viewer `shown`, connected to their socket on the host of `pageOrigin`. `isSessionOver` is whether its session is known to be over, and `onSessionOver` is told once the socket says it is. It keeps `data`, as JSON, in an element nothing on the page reads (`ROOM_PAGE_DATA_ID`). */
export const AsyncRoomPage = ({
	data,
	shown,
	isSessionOver,
	onSessionOver,
	pageOrigin,
	httpClientLayer,
}: RoomPlaybackProps & { readonly isSessionOver: boolean; readonly onSessionOver: () => void }): ReactNode => {
	const [isSocketOpen, setIsSocketOpen] = useState(false);
	const [locale, chooseLocale] = useRoomPageLocale();
	const words = useMemo(() => roomWordsOf({ app: data.app, locale }), [data.app, locale]);
	const { connection, playback, handlers } = useRoomPlayback({ data, shown, pageOrigin, httpClientLayer, onSocketOpen: setIsSocketOpen });
	const values = useAsyncSessionController({ connection, words, actors: data.actors, frameAddress: data.frameAddress });
	const standing = useStanding({ values, playback, names: data.names });
	const onSoundSwitch = useSameFunction(values.onSoundSwitch);
	const hasPlayback = playback !== undefined;
	useEffect(() => {
		if (hasPlayback) {
			onSessionOver();
		}
	}, [hasPlayback, onSessionOver]);
	useEffect(() => {
		document.title = `${data.title}: room ${data.roomId}`;
	}, [data]);
	return (
		<div className="room-page">
			<Bar data={data} shown={shown} isSessionOver={isSessionOver} standing={standing} isSocketOpen={isSocketOpen} notice="" />
			<main className="room">
				<div className="counted-down">
					<AsyncSessionFrame {...values.frame} />
					<Countdown seconds={values.countdownSeconds} />
				</div>
				{values.isFrameSilent ? <Banner status="warning" title={FRAME_SILENT_SENTENCE} /> : null}
				{playback === undefined ? null : <AsyncPlaybackControls playback={playback} handlers={handlers} />}
				<AsyncRoomControls data={data} isSoundOn={values.isSoundOn} onSoundSwitch={onSoundSwitch} locale={locale} onLocale={chooseLocale} />
			</main>
			<script type="application/json" id={ROOM_PAGE_DATA_ID}>
				{JSON.stringify(data)}
			</script>
		</div>
	);
};
