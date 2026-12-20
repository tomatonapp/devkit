/** `/`: the room list, of the room list's data. */
import { createFileRoute } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { requestRoomListData } from '../page_data_request.ts';
import { loadPageData, NoPage, PageFailed } from '../page_loading.tsx';
import { RoomList } from '../room_list/room_list_view.tsx';

export const Route = createFileRoute('/')({
	loader: ({ context }) => loadPageData({ request: requestRoomListData(context.pageOrigin), context }),
	// The rooms change while the list is not shown (a room is opened, an action is applied): it is asked for each time the list is gone to, and never shown from what was kept.
	gcTime: 0,
	component: RoomListPage,
	errorComponent: PageFailed,
});

/** The room list, with the data the route was given, or why it was given none. */
function RoomListPage(): ReactNode {
	const loaded = Route.useLoaderData();
	const { pageOrigin, httpClientLayer } = Route.useRouteContext();
	return 'message' in loaded ? <NoPage message={loaded.message} /> : <RoomList data={loaded.data} pageOrigin={pageOrigin} httpClientLayer={httpClientLayer} />;
}
