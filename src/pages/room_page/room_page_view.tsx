/**
 * The devkit's room page of a sync app, as React: a narrow bar of the devkit's own, and
 * the room under it, held by the session controller and drawn by the page: the
 * frame, the controls under it and the description beside it, connected to
 * the room over a WebSocket for the actor shown, with actions sent as
 * requests.
 *
 * Whose views are shown is the devkit's choice: on the site a person is
 * shown their own. It is fixed for as long as the room page is shown: a link
 * to another actor's views changes the address, and the route shows the
 * room page afresh for them, so a page has one socket, for one actor, and
 * two tabs are two people.
 */
import './room_page.css';
import { Banner } from '@astryxdesign/core/Banner';
import { isSessionOver as isLiveSessionOver, SessionFrame, type RoomConnection, socketRoomConnectionOf, useSessionController } from '@tomatonapp/session-controller';
import { Effect, type Layer } from 'effect';
import type { HttpClient } from 'effect/http';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { roomSocketAddressOf } from '../../shared/api_addresses.ts';
import type { SyncRoomPageData } from '../../shared/room_page_data.ts';
import { standingInWords } from '../../shared/standing.ts';
import { sendActionByRequest } from './action_request.ts';
import { ConfigButton } from './config_drawer.tsx';
import { DescriptionButton, DescriptionDrawer, descriptionOf } from './description/description_drawer.tsx';
import { SessionControls } from './session_controls.tsx';
import { RoomBar } from './room_bar.tsx';
import { roomWordsOf, useRoomPageLocale } from './room_locale.ts';
import { ROOM_PAGE_DATA_ID } from './shown_actor.ts';

/** What the frame's app is said to have not done when it has not said it is ready in time. */
export const FRAME_SILENT_SENTENCE = "The app's frontend has not started.";

/** The room held by the session controller, connected by `connection`: the frame, a line when it has not started, the controls, what was chosen for the session, and the description of the locale shown, whose words the session controller is handed. */
const Room = ({ data, connection }: { readonly data: SyncRoomPageData; readonly connection: RoomConnection }): ReactNode => {
	const [locale, chooseLocale] = useRoomPageLocale();
	const words = useMemo(() => roomWordsOf({ app: data.app, locale }), [data.app, locale]);
	const values = useSessionController({ connection, words, actors: data.actors, frameAddress: data.frameAddress });
	const [isDescriptionOpen, setDescriptionOpen] = useState(false);
	const description = descriptionOf({ app: data.app, locale });
	const hasDescription = description.trim() !== '';
	return (
		<main className="room">
			<SessionFrame {...values.frame} />
			{values.isFrameSilent ? <Banner status="warning" title={FRAME_SILENT_SENTENCE} /> : null}
			<SessionControls
				playback={values.playback}
				isSoundOn={values.isSoundOn}
				controlHandlers={values.controlHandlers}
				locale={locale}
				onLocale={chooseLocale}
			>
				<ConfigButton data={data} locale={locale} />
				{hasDescription ? <DescriptionButton isOpen={isDescriptionOpen} onOpenChange={setDescriptionOpen} /> : null}
			</SessionControls>
			{hasDescription ? <DescriptionDrawer description={description} picturesAddress={data.picturesAddress} isOpen={isDescriptionOpen} onOpenChange={setDescriptionOpen} /> : null}
		</main>
	);
};

/** The room page: the bar, and the room for the actor `shown`, connected to the room's socket on the host of `pageOrigin`, with actions sent there by the HTTP client of `httpClientLayer`. `isSessionOver` is whether its session is over, and `onSessionOver` is told once the socket says it is. It keeps `data`, as JSON, in an element nothing on the page reads (`ROOM_PAGE_DATA_ID`). */
export const RoomPage = ({
	data,
	shown,
	isSessionOver,
	onSessionOver,
	pageOrigin,
	httpClientLayer,
}: {
	readonly data: SyncRoomPageData;
	readonly shown: number;
	readonly isSessionOver: boolean;
	readonly onSessionOver: () => void;
	readonly pageOrigin: string;
	readonly httpClientLayer: Layer.Layer<HttpClient.HttpClient>;
}): ReactNode => {
	const [notice, setNotice] = useState('');
	const [standing, setStanding] = useState('');
	const [isSocketOpen, setIsSocketOpen] = useState(false);
	const connection = useMemo(
		() =>
			socketRoomConnectionOf({
				address: roomSocketAddressOf({ pageOrigin, roomId: data.roomId, actorIndex: shown }),
				sendAction: ({ scene, action }) => {
					void Effect.runPromise(sendActionByRequest({ pageOrigin, roomId: data.roomId, actorIndex: shown, scene, action }).pipe(Effect.provide(httpClientLayer))).then(setNotice);
				},
				onSocketOpen: setIsSocketOpen,
				onLiveSession: (liveSession) => {
					setStanding(standingInWords({ names: data.names, scene: liveSession.scene, awaitedActors: liveSession.awaitedActors, result: liveSession.result, failed: liveSession.failed }));
					if (isLiveSessionOver(liveSession)) {
						onSessionOver();
					}
				},
			}),
		[data, shown, onSessionOver, pageOrigin, httpClientLayer],
	);
	useEffect(() => {
		document.title = `${data.title}: room ${data.roomId}`;
	}, [data]);
	return (
		<div className="room-page">
			<RoomBar data={data} shown={shown} isSessionOver={isSessionOver} standing={standing} isSocketOpen={isSocketOpen} notice={notice} />
			<Room data={data} connection={connection} />
			<script type="application/json" id={ROOM_PAGE_DATA_ID}>
				{JSON.stringify(data)}
			</script>
		</div>
	);
};
