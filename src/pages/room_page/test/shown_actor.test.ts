/** Whose views the room page shows: the actor its address names, or the audience, read from the address's search; and the address that names them. */
import { describe, expect, it } from 'vitest';
import type { RoomPageData } from '../../../shared/room_page_data.ts';
import { actorOfSearch, roomPagePathOf, shownActorsOf, shownOf } from '../shown_actor.ts';

/** Ann and Cy are people, and Bo, actor 1, an agent. */
const DATA = { names: ['Ann', 'Bo', 'Cy'], personIndices: [0, 2], firstShown: 0, hasRevealedViews: true } as unknown as RoomPageData;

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

describe('shownActorsOf', () => {
	it('is each person and the audience while the session goes on, and once it is over each actor in order, the audience, and the revealed views of a session that has them', () => {
		const without = { ...DATA, hasRevealedViews: false };
		expect(shownActorsOf({ data: DATA, isSessionOver: false })).toEqual([0, 2, -1]);
		expect(shownActorsOf({ data: DATA, isSessionOver: true })).toEqual([0, 1, 2, -1, -2]);
		expect(shownActorsOf({ data: without, isSessionOver: true })).toEqual([0, 1, 2, -1]);
	});

	it('is each person and the audience in an async room, and each agent and the revealed view too once its session is over', () => {
		const asyncData = { type: 'async', names: ['Ann', 'Bo', 'Cy'], personIndices: [0, 2], firstShown: 0 } as unknown as RoomPageData;
		expect([true, false].map((isSessionOver) => shownActorsOf({ data: asyncData, isSessionOver }))).toEqual([[0, 1, 2, -1, -2], [0, 2, -1]]);
	});
});

describe('shownOf', () => {
	it("is the revealed views the address names once the session is over, and the page's first while it goes on", () => {
		expect([true, false].map((isSessionOver) => shownOf({ data: DATA, actor: -2, isSessionOver }))).toEqual([-2, 0]);
	});

	it('is the person the address names, or the audience', () => {
		expect(shownOf({ data: DATA, actor: 2, isSessionOver: true })).toBe(2);
		expect(shownOf({ data: DATA, actor: -1, isSessionOver: true })).toBe(-1);
	});

	it("is the agent the address names once the session is over, and the page's first while it goes on", () => {
		expect([true, false].map((isSessionOver) => shownOf({ data: DATA, actor: 1, isSessionOver }))).toEqual([1, 0]);
	});

	it("is the page's first for an address that names nobody, or no actor at all", () => {
		expect(shownOf({ data: DATA, actor: undefined, isSessionOver: true })).toBe(0);
		expect(shownOf({ data: DATA, actor: 3, isSessionOver: true })).toBe(0);
	});
});
