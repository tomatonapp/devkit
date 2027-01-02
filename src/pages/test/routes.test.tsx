/** The pages' routes (`routes/`, on the router of `router.tsx`): what each address shows, the data it asks for, and what it says when it is given none. */
import { describe, expect, it } from 'vitest';
import type { RoomPageData } from '../../shared/room_page_data.ts';
import { renderPageAt } from './test_pages.tsx';

const ROOM: Partial<RoomPageData> = {
	roomId: 'r1',
	appId: 'pick-up',
	title: 'Pick Up',
	names: ['Actor 1', 'Actor 2'],
	personIndices: [0, 1],
	actors: [],
	app: { localeDirectories: { 'en-US': 'en' }, defaultLocaleDirectory: 'en', directories: { en: { displayStrings: { app: 'Pick Up', agents: [], config: {}, agentConfigs: [] }, appStrings: {}, description: '' } } },
	config: {},
	agentActorConfigs: [],
	frameAddress: 'http://localhost:5182/',
	picturesAddress: 'http://localhost:5182/metadata/images/',
	firstShown: 1,
	isSessionOver: false,
	hasRevealedViews: false,
};

describe('the routes', () => {
	it("shows the room list at /, from the room list's data", async () => {
		const { html, asked } = await renderPageAt({
			path: '/',
			responses: { '/api/rooms': { status: 200, body: { app: { message: 'no app' }, appId: 'pick-up', rooms: [], roomsFolder: '/r', maxRootSeed: 1 } } },
		});
		expect(asked).toEqual(['/api/rooms']);
		expect(html).toContain('class="room-list"');
	});

	it("shows a room at /<app id>/room/<room id>, from the room's data, for the room's first when the address names nobody", async () => {
		const { html, asked } = await renderPageAt({ path: '/pick-up/room/r1', responses: { '/api/rooms/r1': { status: 200, body: ROOM } } });
		expect(asked).toEqual(['/api/rooms/r1']);
		expect(html).toContain('Shown as Actor 2<');
	});

	it('shows the actor the address names, and the audience', async () => {
		const responses = { '/api/rooms/r1': { status: 200, body: ROOM } };
		expect((await renderPageAt({ path: '/pick-up/room/r1?actor=0', responses })).html).toContain('Shown as Actor 1<');
		expect((await renderPageAt({ path: '/pick-up/room/r1?actor=-1', responses })).html).toContain('Shown as The audience');
	});

	it('says why a room is not shown, with a link back, when the server gives no data for it', async () => {
		const { html } = await renderPageAt({ path: '/pick-up/room/r9', responses: { '/api/rooms/r9': { status: 404, body: { message: 'there is no room r9' } } } });
		expect(html).toContain('<main class="no-room"><p>there is no room r9.</p>');
		expect(html).toMatch(/<a [^>]*href="\/"[^>]*>All rooms<\/a>/u);
	});

	it('says there is no such app for a room of another app id', async () => {
		const { html } = await renderPageAt({ path: '/other-app/room/r1', responses: { '/api/rooms/r1': { status: 200, body: ROOM } } });
		expect(html).toContain('There is no app other-app here: the devkit serves pick-up.');
	});

	it('says so when the server cannot be read', async () => {
		const { html } = await renderPageAt({ path: '/pick-up/room/r1', responses: { '/api/rooms/r1': { status: 500, body: 'not JSON of a refusal' } } });
		expect(html).toContain('the server gave no answer it could read.');
	});

	it('says there is no page at any other address', async () => {
		const { html, asked } = await renderPageAt({ path: '/nothing/here', responses: {} });
		expect(asked).toEqual([]);
		expect(html).toContain('There is no page here.');
	});
});
