/** The rows of the bar's menu of whose views are shown: one for each person and for the audience, one for the revealed views once the session is over, and none for an agent. The bar itself is drawn by the room page's test. */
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
	isSessionOver: false,
	hasRevealedViews: true,
};

describe('shownActorItemsOf', () => {
	const items = shownActorItemsOf({ data: DATA, shown: 2, isSessionOver: false });

	it("links to the page of each person and of the audience, by name, and to no agent's", () => {
		expect(items.map((item) => ('label' in item ? [item.label, item.href] : []))).toEqual([
			['Actor 0: Ann', '/pick-up/room/r1?actor=0'],
			['Actor 2: Bo', '/pick-up/room/r1?actor=2'],
			['The audience', '/pick-up/room/r1?actor=-1'],
		]);
	});

	it('offers the revealed views last, once the session is over, of a session that has them alone', () => {
		const lastOf = ({ hasRevealedViews, shown }: { readonly hasRevealedViews: boolean; readonly shown: number }) => {
			const last = shownActorItemsOf({ data: { ...DATA, hasRevealedViews }, shown, isSessionOver: true }).at(-1);
			return last !== undefined && 'label' in last ? [last.label, last.href, last.icon !== undefined] : [];
		};
		expect(lastOf({ hasRevealedViews: true, shown: -2 })).toEqual(['Everything revealed', '/pick-up/room/r1?actor=-2', true]);
		expect(lastOf({ hasRevealedViews: false, shown: -1 })).toEqual(['The audience', '/pick-up/room/r1?actor=-1', true]);
	});

	it('marks the one shown, and no other', () => {
		expect(items.map((item) => 'icon' in item && item.icon !== undefined)).toEqual([false, true, false]);
	});
});
