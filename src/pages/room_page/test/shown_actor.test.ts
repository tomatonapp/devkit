/** Whose views the room page shows: the person its address names, or the audience, read from the address's search; and the address that names them. */
import { describe, expect, it } from 'vitest';
import type { RoomPageData } from '../../../shared/room_page_data.ts';
import { actorOfSearch, roomPagePathOf, shownOf } from '../shown_actor.ts';

/** Ann and Cy are people, and Bo, actor 1, an agent. */
const DATA = { names: ['Ann', 'Bo', 'Cy'], personIndices: [0, 2], firstShown: 0 } as unknown as RoomPageData;

describe('roomPagePathOf', () => {
	it('names the room of the app, and whose views it shows in its search', () => {
		expect(roomPagePathOf({ appId: 'pick-up', roomId: 'r1', actorIndex: -1 })).toBe('/pick-up/room/r1?actor=-1');
		expect(actorOfSearch(Object.fromEntries(new URL(roomPagePathOf({ appId: 'pick-up', roomId: 'r1', actorIndex: 2 }), 'http://localhost').searchParams))).toEqual({ actor: 2 });
	});
});

describe('actorOfSearch', () => {
	it('reads the actor the address names, as the router hands it over: a number, or the text of one', () => {
		expect([actorOfSearch({ actor: 2 }), actorOfSearch({ actor: '-1' })]).toEqual([{ actor: 2 }, { actor: -1 }]);
	});

	it('reads nothing from an address that names no whole number, and leaves out anything else in it', () => {
		expect([actorOfSearch({}), actorOfSearch({ actor: 'Ann' }), actorOfSearch({ actor: 1.5 }), actorOfSearch({ other: 1 })]).toEqual([{}, {}, {}, {}]);
	});
});

describe('shownOf', () => {
	it('is the person the address names, or the audience', () => {
		expect(shownOf({ data: DATA, actor: 2 })).toBe(2);
		expect(shownOf({ data: DATA, actor: -1 })).toBe(-1);
	});

	it("is the page's first for an address that names an agent, whose views are not shown", () => {
		expect(shownOf({ data: DATA, actor: 1 })).toBe(0);
	});

	it("is the page's first for an address that names nobody, or no actor at all", () => {
		expect(shownOf({ data: DATA, actor: undefined })).toBe(0);
		expect(shownOf({ data: DATA, actor: 3 })).toBe(0);
	});
});
