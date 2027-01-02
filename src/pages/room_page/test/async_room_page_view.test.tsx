/** The room page of an async room as it is first drawn, through the pages' router (`test/test_pages.tsx`), the countdown over its frame, and when the seconds left are counted on. */
import { renderToString } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AsyncRoomPageData } from '../../../shared/room_page_data.ts';
import { renderPageAt } from '../../test/test_pages.tsx';
import { Countdown, isClockGoingOn } from '../async_room_page_view.tsx';

const DATA: AsyncRoomPageData = {
	type: 'async',
	roomId: 'r1',
	appId: 'lanes',
	title: 'Lanes',
	names: ['Actor 1', 'Steps', 'Actor 3'],
	personIndices: [0, 2],
	actors: [],
	app: { localeDirectories: { 'en-US': 'en' }, defaultLocaleDirectory: 'en', directories: { en: { displayStrings: { app: 'Lanes', agents: [], config: {}, agentConfigs: [] }, appStrings: {}, description: 'Walk along your lane.\n' } } },
	config: {},
	agentActorConfigs: [],
	frameAddress: 'http://localhost:5182/',
	picturesAddress: 'http://localhost:5182/metadata/images/',
	firstShown: 0,
	sessionSeconds: 20,
	countdownSeconds: 5,
};

/** The room page of `data` at `path`, as HTML. */
const pageOf = async ({ data = DATA, path }: { readonly data?: AsyncRoomPageData; readonly path: string }): Promise<string> =>
	(await renderPageAt({ path, responses: { '/api/rooms/r1': { status: 200, body: data } } })).html;

describe('AsyncRoomPage', () => {
	let html: string;
	beforeAll(async () => {
		vi.stubGlobal('navigator', { languages: ['en-GB'] });
		html = await pageOf({ path: '/lanes/room/r1?actor=2' });
	});
	afterAll(() => {
		vi.unstubAllGlobals();
	});

	it('has the bar of a sync room: the room, whose views are shown, and a socket not connected yet', () => {
		expect(html).toMatch(/>Lanes<\/span><span [^>]*>Room r1<\/span>/u);
		expect(html).toContain('Shown as Actor 3<');
		expect(html).toMatch(/<span [^>]*id="socket"[^>]*>Not connected<\/span>/u);
	});

	it('offers what was chosen for the session, and nothing where nothing was to be chosen', async () => {
		const path = '/lanes/room/r1?actor=2';
		expect(await pageOf({ path, data: { ...DATA, agentActorConfigs: [{ actorIndex: 1, agentNumber: 0, config: { haste: true } }] } })).toMatch(/<dialog [^>]*aria-label="Config".*?Actor 2: Steps.*?haste.*?On/u);
		expect(html).not.toContain('config-button');
	});

	it('shows the audience, and the first for an agent and for the revealed view, since the session is not known to be over yet', async () => {
		expect(await pageOf({ path: '/lanes/room/r1?actor=-1' })).toContain('Shown as The audience');
		for (const actor of [1, -2]) {
			expect(await pageOf({ path: `/lanes/room/r1?actor=${actor}` }), String(actor)).toContain('<div id="shown-actor" data-actor="0">');
		}
	});

	it('holds the frame on the sandbox, titled in the words of the locale, with no countdown before the room has told of one', () => {
		expect(html).toContain('src="http://localhost:5182/" sandbox="allow-scripts"');
		expect(html).toContain('title="Lanes"');
		expect(html).not.toContain('class="countdown"');
	});

	it('has the sound switch, the choice of locale and the description under the frame, and no playback before the session is over', () => {
		expect(html).toMatch(/class="[^"]*control-sound/u);
		expect(html).toMatch(/<button id="locale" /u);
		expect(html).toContain('<p>Walk along your lane.</p>');
		expect(html).not.toMatch(/view-slider|time-slider|control-first|control-togglePlaying/u);
	});

	it('keeps its data as JSON, for the tools that drive the page', () => {
		expect(html).toContain('<script type="application/json" id="room-page-data">');
		expect(html).toContain('"countdownSeconds":5');
	});
});

describe('Countdown', () => {
	it('is the number of seconds left until the first tick, and nothing once the ticks have begun', () => {
		expect(renderToString(<Countdown seconds={3} />)).toBe('<div class="countdown" role="timer" aria-label="Seconds until the session starts">3</div>');
		expect(renderToString(<Countdown seconds={undefined} />)).toBe('');
	});
});

describe('isClockGoingOn', () => {
	it("is the session's own before there is a playback, and then while that plays and does not wait", () => {
		const playback = { positionMilliseconds: 0, endMilliseconds: 10_000, isPlaying: true, isLoading: false, hasFailedToLoad: false };
		expect([undefined, playback, { ...playback, isLoading: true }, { ...playback, isPlaying: false }].map(isClockGoingOn)).toEqual([true, true, false, false]);
	});
});
