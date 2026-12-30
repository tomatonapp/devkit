/**
 * `/<app id>/room/<room id>?actor=<n>`: a room, of the room page's data,
 * for whose views the address names. A room of another app id than the one
 * the devkit serves is a page that says so.
 *
 * Whose views is the route's search (`?actor=<n>`), declared here and
 * nowhere else. The room's data is the same whoever is shown, so the loader
 * does not depend on the search, and going to another actor's views asks
 * for nothing again. That the session is over is kept here, above the room page of one
 * actor, so that an agent's views and the revealed ones may be gone to once it is.
 */
import { createFileRoute } from '@tanstack/react-router';
import { type ReactNode, useCallback, useState } from 'react';
import type { RoomPageData } from '../../../../shared/room_page_data.ts';
import { requestRoomPageData } from '../../../page_data_request.ts';
import { loadPageData, NoPage, type PageLoaded, PageFailed } from '../../../page_loading.tsx';
import { AsyncRoomPage } from '../../../room_page/async_room_page_view.tsx';
import { RoomPage } from '../../../room_page/room_page_view.tsx';
import { actorOfSearch, shownOf } from '../../../room_page/shown_actor.ts';

export const Route = createFileRoute('/$appId/room/$roomId')({
	validateSearch: actorOfSearch,
	loader: async ({ context, params }): Promise<PageLoaded<RoomPageData>> => {
		const loaded = await loadPageData({ request: requestRoomPageData({ pageOrigin: context.pageOrigin, roomId: params.roomId }), context });
		return 'data' in loaded && loaded.data.appId !== params.appId ? { message: `There is no app ${params.appId} here: the devkit serves ${loaded.data.appId}` } : loaded;
	},
	// What a room page is given does not change while it is open, and asking for it again would open its socket again: it is asked for each time the room is gone to, and kept only while it is shown.
	staleTime: Number.POSITIVE_INFINITY,
	gcTime: 0,
	component: RoomRoutePage,
	errorComponent: PageFailed,
});

/** A room, for whose views the address names, or why it is not shown: shown afresh when whose views change, so that one actor's views never mix with another's. */
function RoomRoutePage(): ReactNode {
	const loaded = Route.useLoaderData();
	const { actor } = Route.useSearch();
	const { pageOrigin, httpClientLayer } = Route.useRouteContext();
	const [hasEnded, setHasEnded] = useState(false);
	const onSessionOver = useCallback(() => setHasEnded(true), []);
	if ('message' in loaded) {
		return <NoPage message={loaded.message} />;
	}
	const { data } = loaded;
	const isSessionOver = hasEnded || (data.type === 'sync' && data.isSessionOver);
	const shown = shownOf({ data, actor, isSessionOver });
	const shownProps = { shown, isSessionOver, onSessionOver, pageOrigin, httpClientLayer };
	const key = `${data.roomId} ${shown}`;
	return data.type === 'async' ? <AsyncRoomPage key={key} data={data} {...shownProps} /> : <RoomPage key={key} data={data} {...shownProps} />;
}
