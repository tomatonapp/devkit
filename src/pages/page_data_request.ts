/**
 * The requests the devkit's pages ask the server for a page's data with, the
 * seconds a finished async session is played back from among it.
 *
 * The data is read as it is, since the server writes it to the same types
 * (`shared/`); why it was not given is read with a schema (`RefusalResponse`).
 */
import { Data, Effect } from 'effect';
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';
import { roomAddressOf, roomsAddressOf, roomSecondsAddressOf } from '../shared/api_addresses.ts';
import { RefusalResponse, type RoomSecondsResponse } from '../shared/api_shapes.ts';
import type { RoomListData } from '../shared/room_list_data.ts';
import type { RoomPageData } from '../shared/room_page_data.ts';

/** A page's data could not be had, and why, in words for the page. */
export class PageDataRefused extends Data.TaggedError('PageDataRefused')<{ readonly message: string }> {}

/** What is said when the server's response cannot be read. */
const UNREADABLE = new PageDataRefused({ message: 'the server gave no answer it could read' });

/** Why the server gave no data, from its response. */
const refusalOf = (response: HttpClientResponse.HttpClientResponse): Effect.Effect<never, PageDataRefused> =>
	HttpClientResponse.schemaBodyJson(RefusalResponse)(response).pipe(
		Effect.matchEffect({ onSuccess: ({ message }) => Effect.fail(new PageDataRefused({ message })), onFailure: () => Effect.fail(UNREADABLE) }),
	);

/** The data the server gives at `address`, as it wrote it. */
const requestPageData = <PageData>(address: string): Effect.Effect<PageData, PageDataRefused, HttpClient.HttpClient> =>
	HttpClient.execute(HttpClientRequest.get(address)).pipe(
		Effect.mapError(() => new PageDataRefused({ message: 'the server cannot be reached' })),
		Effect.flatMap((response) =>
			response.status === 200
				? response.json.pipe(
						Effect.map((data) => data as PageData),
						Effect.mapError(() => UNREADABLE),
					)
				: refusalOf(response),
		),
	);

/** The room list's data, from the host of `pageOrigin`. */
export const requestRoomListData = (pageOrigin: string): Effect.Effect<RoomListData, PageDataRefused, HttpClient.HttpClient> =>
	requestPageData<RoomListData>(roomsAddressOf(pageOrigin));

/** The room page's data of the room `roomId`, from the host of `pageOrigin`. */
export const requestRoomPageData = ({ pageOrigin, roomId }: { readonly pageOrigin: string; readonly roomId: string }): Effect.Effect<RoomPageData, PageDataRefused, HttpClient.HttpClient> =>
	requestPageData<RoomPageData>(roomAddressOf({ pageOrigin, roomId }));

/** The seconds of the session of the async room `roomId`, which is over, from second `from`, as `actorIndex` was shown them: as many as the server gives at once, and none past the end. */
export const requestRoomSeconds = (asked: {
	readonly pageOrigin: string;
	readonly roomId: string;
	readonly actorIndex: number;
	readonly from: number;
}): Effect.Effect<RoomSecondsResponse['seconds'], PageDataRefused, HttpClient.HttpClient> => requestPageData<RoomSecondsResponse>(roomSecondsAddressOf(asked)).pipe(Effect.map(({ seconds }) => seconds));
