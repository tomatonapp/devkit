/** The rows of the bar's menu of whose views are shown: one for each person and for the audience, and none for an agent. The bar itself is drawn by the room page's test. */
import { describe, expect, it } from 'vitest';
import type { RoomPageData } from '../../../shared/room_page_data.ts';
import { shownActorItemsOf } from '../room_bar.tsx';

const DATA: RoomPageData = {
	roomId: 'r1',
	appId: 'pick-up',
	title: 'Pick Up',
	names: ['Ann', 'Takes the most', 'Bo'],
	personIndices: [0, 2],
	actors: [],
	app: { localeDirectories: { 'en-US': 'en' }, defaultLocaleDirectory: 'en', directories: {} },
	frameAddress: 'http://localhost:5182/',
	picturesAddress: 'http://localhost:5182/metadata/images/',
	firstShown: 2,
};

describe('shownActorItemsOf', () => {
	const items = shownActorItemsOf({ data: DATA, shown: 2 });

	it("links to the page of each person and of the audience, by name, and to no agent's", () => {
		expect(items.map((item) => ('label' in item ? [item.label, item.href] : []))).toEqual([
			['Actor 0: Ann', '/pick-up/room/r1?actor=0'],
			['Actor 2: Bo', '/pick-up/room/r1?actor=2'],
			['The audience', '/pick-up/room/r1?actor=-1'],
		]);
	});

	it('marks the one shown, and no other', () => {
		expect(items.map((item) => 'icon' in item && item.icon !== undefined)).toEqual([false, true, false]);
	});
});
