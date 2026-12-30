/** Whose views a room page shows, read from its address (`?actor=<n>`, the search of the room's route), so that two tabs of one browser are two people. */
import { type RoomPageData, AUDIENCE, REVEALED } from '../../shared/room_page_data.ts';

/** The id of the element the room page keeps its data in, as JSON, for the tools that drive the page in a browser. */
export const ROOM_PAGE_DATA_ID = 'room-page-data';

/** The path of the room page of `roomId`, a room of `appId`, showing the views of `actorIndex`, an actor's index, -1 for the audience or -2 for the revealed views. */
export const roomPagePathOf = ({ appId, roomId, actorIndex }: { readonly appId: string; readonly roomId: string; readonly actorIndex: number }): string =>
	`/${appId}/room/${roomId}?actor=${actorIndex}`;

/** The search of a room's address, as the router reads it (`validateSearch`): the actor it names (`?actor=<n>`), a whole number, or none. Anything else in it is left out. */
export const actorOfSearch = (search: Record<string, unknown>): { readonly actor?: number } => {
	const actor = typeof search.actor === 'string' ? Number(search.actor) : search.actor;
	return typeof actor === 'number' && Number.isInteger(actor) ? { actor } : {};
};

/** Whose views a page may show, in the order of its menu: each person, by index, and the audience; and once the session is over (`isSessionOver`), each agent too, in actor order with the people, and its revealed views, which that of an async room always has. */
export const shownActorsOf = ({ data, isSessionOver }: { readonly data: RoomPageData; readonly isSessionOver: boolean }): ReadonlyArray<number> => [
	...(isSessionOver ? data.names.keys() : data.personIndices),
	AUDIENCE,
	...(isSessionOver && (data.type === 'async' || data.hasRevealedViews) ? [REVEALED] : []),
];

/** Whose views the page shows: those the address names (`actor`), and the page's first for an address that names none the page may show (nobody, no actor at all, an agent of a session that goes on, or the revealed views of one that goes on or has none). */
export const shownOf = ({ data, actor, isSessionOver }: { readonly data: RoomPageData; readonly actor: number | undefined; readonly isSessionOver: boolean }): number =>
	actor !== undefined && shownActorsOf({ data, isSessionOver }).includes(actor) ? actor : data.firstShown;
