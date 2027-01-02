/** The rows of the bar's menu of whose views are shown: one for each person and for the audience, and once the session is over one for each agent and for the revealed views. The bar itself is drawn by the room page's test. */
import { describe, expect, it } from 'vitest';
import type { AsyncRoomPageData, SyncRoomPageData } from '../../../shared/room_page_data.ts';
import { shownActorItemsOf } from '../room_bar.tsx';

const DATA: SyncRoomPageData = {
	type: 'sync',
	roomId: 'r1',
	appId: 'pick-up',
	title: 'Pick Up',
	names: ['Actor 1', 'Takes the most', 'Actor 3'],
	personIndices: [0, 2],
	actors: [],
	app: { localeDirectories: { 'en-US': 'en' }, defaultLocaleDirectory: 'en', directories: {} },
	config: {},
	agentActorConfigs: [],
	frameAddress: 'http://localhost:5182/',
	picturesAddress: 'http://localhost:5182/metadata/images/',
	firstShown: 2,
	isSessionOver: false,
	hasRevealedViews: true,
};

describe('shownActorItemsOf', () => {
	const items = shownActorItemsOf({ data: DATA, shown: 2, isSessionOver: false });

	it("links to the page of each person and of the audience, by name, and to no agent's while the session goes on", () => {
		expect(items.map((item) => ('label' in item ? [item.label, item.href] : []))).toEqual([
			['Actor 1', '/pick-up/room/r1?actor=0'],
			['Actor 3', '/pick-up/room/r1?actor=2'],
			['The audience', '/pick-up/room/r1?actor=-1'],
		]);
	});

	it("links to each actor's page in actor order once the session is over, an agent's by its number counted from 1 and its name", () => {
		const itemsOnceOver = shownActorItemsOf({ data: DATA, shown: 1, isSessionOver: true });
		expect(itemsOnceOver.map((item) => ('label' in item ? [item.label, item.href, item.icon !== undefined] : []))).toEqual([
			['Actor 1', '/pick-up/room/r1?actor=0', false],
			['Actor 2: Takes the most', '/pick-up/room/r1?actor=1', true],
			['Actor 3', '/pick-up/room/r1?actor=2', false],
			['The audience', '/pick-up/room/r1?actor=-1', false],
			['Everything revealed', '/pick-up/room/r1?actor=-2', false],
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

	it('offers the revealed view of every async room last, once its session is over alone', () => {
		const { isSessionOver: _isSessionOver, hasRevealedViews: _hasRevealedViews, ...common } = DATA;
		const data: AsyncRoomPageData = { ...common, type: 'async', sessionSeconds: 20, countdownSeconds: 5 };
		const lastLabelOf = (isSessionOver: boolean) => {
			const last = shownActorItemsOf({ data, shown: 0, isSessionOver }).at(-1);
			return last !== undefined && 'label' in last ? last.label : undefined;
		};
		expect([false, true].map(lastLabelOf)).toEqual(['The audience', 'Everything revealed']);
	});

	it('marks the one shown, and no other', () => {
		expect(items.map((item) => 'icon' in item && item.icon !== undefined)).toEqual([false, true, false]);
	});
});
