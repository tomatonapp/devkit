/** Every address under `/api/`, spelled once: the server lists each as a route, a path with `:roomId` where the room id goes, and the pages ask each on the page's own host, the room id written in. */

/** What every address here starts with, and what the first port passes on. */
export const API_PREFIX = '/api/';

/** The room list's data (GET), and where a room is opened (POST). */
export const ROOMS_ROUTE = '/api/rooms';

/** A room page's data (GET). */
export const ROOM_ROUTE = '/api/rooms/:roomId';

/** What an actor of a room is shown and may do now (GET, `?actor=<n>`), for the tools that drive the page in a browser. */
export const ROOM_VIEW_ROUTE = '/api/rooms/:roomId/view';

/** What one viewer was shown in the seconds of an async room's session that is over (GET, `?actor=<n>&from=<second>`), from the second named, or from 0, at most `MOST_SECONDS_A_REQUEST` of them. */
export const ROOM_SECONDS_ROUTE = '/api/rooms/:roomId/seconds';

/** How many seconds of a session one request is given at most. */
export const MOST_SECONDS_A_REQUEST = 10;

/** A room's socket (GET, upgraded, `?actor=<n>`). */
export const ROOM_SOCKET_ROUTE = '/api/rooms/:roomId/socket';

/** Where a room's actions are sent (POST). */
export const ROOM_ACTIONS_ROUTE = '/api/rooms/:roomId/actions';

/** The address of `route` on the host of `pageOrigin`, with `roomId` written where the route has `:roomId`. */
const roomAddressOn = ({ pageOrigin, route, roomId }: { readonly pageOrigin: string; readonly route: string; readonly roomId: string }): string =>
	`${pageOrigin}${route.replace(':roomId', encodeURIComponent(roomId))}`;

/** The address of the room list's data, and where a room is opened, on the host of `pageOrigin`. */
export const roomsAddressOf = (pageOrigin: string): string => `${pageOrigin}${ROOMS_ROUTE}`;

/** The address of the room page's data of the room `roomId`, on the host of `pageOrigin`. */
export const roomAddressOf = ({ pageOrigin, roomId }: { readonly pageOrigin: string; readonly roomId: string }): string => roomAddressOn({ pageOrigin, route: ROOM_ROUTE, roomId });

/** The address of the seconds of the session of the room `roomId` from second `from`, as `actorIndex` was shown them, on the host of `pageOrigin`. */
export const roomSecondsAddressOf = ({ pageOrigin, roomId, actorIndex, from }: { readonly pageOrigin: string; readonly roomId: string; readonly actorIndex: number; readonly from: number }): string =>
	`${roomAddressOn({ pageOrigin, route: ROOM_SECONDS_ROUTE, roomId })}?actor=${actorIndex}&from=${from}`;

/** The address a room's actions are sent to, on the host of `pageOrigin`. */
export const roomActionsAddressOf = ({ pageOrigin, roomId }: { readonly pageOrigin: string; readonly roomId: string }): string =>
	roomAddressOn({ pageOrigin, route: ROOM_ACTIONS_ROUTE, roomId });

/** The address of the socket of the room `roomId` for `actorIndex`, on the host of `pageOrigin`: `ws:` for a page of `http:`, `wss:` for one of `https:`. */
export const roomSocketAddressOf = ({ pageOrigin, roomId, actorIndex }: { readonly pageOrigin: string; readonly roomId: string; readonly actorIndex: number }): string =>
	`${roomAddressOn({ pageOrigin: pageOrigin.replace(/^http/u, 'ws'), route: ROOM_SOCKET_ROUTE, roomId })}?actor=${actorIndex}`;
