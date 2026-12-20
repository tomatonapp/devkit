/** Whose views a room page shows, read from its address (`?actor=<n>`, the search of the room's route), so that two tabs of one browser are two people. */
import { type RoomPageData, AUDIENCE } from '../../shared/room_page_data.ts';

/** The id of the element the room page keeps its data in, as JSON, for the tools that drive the page in a browser. */
export const ROOM_PAGE_DATA_ID = 'room-page-data';

/** The path of the room page of `roomId`, a room of `appId`, showing the views of `actorIndex`, a person's index or -1 for the audience. */
export const roomPagePathOf = ({ appId, roomId, actorIndex }: { readonly appId: string; readonly roomId: string; readonly actorIndex: number }): string =>
	`/${appId}/room/${roomId}?actor=${actorIndex}`;

/** The search of a room's address, as the router reads it (`validateSearch`): the actor it names (`?actor=<n>`), a whole number, or none. Anything else in it is left out. */
export const actorOfSearch = (search: Record<string, unknown>): { readonly actor?: number } => {
	const actor = typeof search.actor === 'string' ? Number(search.actor) : search.actor;
	return typeof actor === 'number' && Number.isInteger(actor) ? { actor } : {};
};

/** Whether `actorIndex` is a person of the room, or the audience: whose views a page may show. */
const isShownActor = ({ data, actorIndex }: { readonly data: RoomPageData; readonly actorIndex: number }): boolean => actorIndex === AUDIENCE || data.personIndices.includes(actorIndex);

/** Whose views the page shows: the person the address names (`actor`), or the audience (`-1`), and the page's first for an address that names neither (an agent, nobody, or no actor at all). */
export const shownOf = ({ data, actor }: { readonly data: RoomPageData; readonly actor: number | undefined }): number =>
	actor !== undefined && isShownActor({ data, actorIndex: actor }) ? actor : data.firstShown;
