/** The room page as it is first drawn, through the pages' router (`test/test_pages.tsx`): the devkit's bar, the room the session controller holds with the controls and the description the page draws, and its data for the tools. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SyncRoomPageData } from '../../../shared/room_page_data.ts';
import { renderPageAt } from '../../test/test_pages.tsx';

/** English, with a description, for en-US, and Japanese, with none, for ja-JP. */
const DATA: SyncRoomPageData = {
	type: 'sync',
	roomId: 'r1',
	appId: 'pick-up',
	title: 'Pick Up',
	names: ['Actor 1', 'Takes the most', 'Actor 3'],
	personIndices: [0, 2],
	actors: [],
	app: {
		localeDirectories: { 'en-US': 'en', 'ja-JP': 'ja' },
		defaultLocaleDirectory: 'en',
		directories: {
			en: { displayStrings: { app: 'Pick Up', agents: [], config: {}, agentConfigs: [] }, appStrings: {}, description: '# Pick Up\n\nTake up to three cards.\n' },
			ja: { displayStrings: { app: 'ピックアップ', agents: [], config: {}, agentConfigs: [] }, appStrings: {}, description: '' },
		},
	},
	config: {},
	agentActorConfigs: [],
	frameAddress: 'http://localhost:5182/',
	picturesAddress: 'http://localhost:5182/metadata/images/',
	firstShown: 2,
	isSessionOver: false,
	hasRevealedViews: true,
};

/** The room page of `data` at `path`, as HTML. */
const pageOf = async ({ data = DATA, path = '/pick-up/room/r1?actor=2' }: { readonly data?: SyncRoomPageData; readonly path?: string } = {}): Promise<string> =>
	(await renderPageAt({ path, responses: { '/api/rooms/r1': { status: 200, body: data } } })).html;

describe('RoomPage', () => {
	let html: string;
	beforeAll(async () => {
		vi.stubGlobal('navigator', { languages: ['en-GB', 'ja-JP'] });
		html = await pageOf();
	});
	afterAll(() => {
		vi.unstubAllGlobals();
	});

	it('has the link back, the app and the room, and whose views are shown, with a menu of the others', () => {
		expect(html).toMatch(/<a [^>]*href="\/"[^>]*><span [^>]*>All rooms<\/span><\/a>/u);
		expect(html).toMatch(/>Pick Up<\/span><span [^>]*>Room r1<\/span>/u);
		expect(html).toMatch(/<div id="shown-actor" data-actor="2"><button [^>]*aria-haspopup="menu"[^>]*>.*?Shown as Actor 3<\/span>/u);
	});

	it("shows the audience, or the room's first, when the address names nobody", async () => {
		expect(await pageOf({ path: '/pick-up/room/r1?actor=-1' })).toContain('Shown as The audience');
		expect(await pageOf({ path: '/pick-up/room/r1?actor=3' })).toContain('<div id="shown-actor" data-actor="2">');
	});

	it("shows an agent once the session is over, and the room's first while it goes on", async () => {
		const path = '/pick-up/room/r1?actor=1';
		expect(await pageOf({ path, data: { ...DATA, isSessionOver: true } })).toContain('Shown as Actor 2: Takes the most');
		expect(await pageOf({ path })).toContain('<div id="shown-actor" data-actor="2">');
	});

	it('shows the revealed views once the session is over, and the room\'s first while it goes on', async () => {
		const path = '/pick-up/room/r1?actor=-2';
		expect(await pageOf({ path, data: { ...DATA, isSessionOver: true } })).toContain('Shown as Everything revealed');
		expect(await pageOf({ path })).toContain('<div id="shown-actor" data-actor="2">');
	});

	it('says the socket is not connected before it opens, and nothing of an action yet', () => {
		expect(html).toMatch(/<span [^>]*id="socket"[^>]*>Not connected<\/span>/u);
		expect(html).toContain('<div id="notice" role="alert"></div>');
	});

	it('says it is for development, and holds the frame on the sandbox, with where the playback is', () => {
		expect(html).toContain('For development: this page shows any person&#x27;s own view');
		expect(html).toContain('src="http://localhost:5182/" sandbox="allow-scripts"');
		expect(html).toContain('data-view-index="-1" data-view-count="0" data-playing="true" data-seconds-between-views="1"');
	});

	it('draws the controls under the frame, with the choice of locale, and not the line of a frame that has not started', () => {
		expect(html.indexOf('class="session-frame"')).toBeLessThan(html.indexOf('control-first'));
		expect(html).toMatch(/<div id="view-slider" role="slider"/u);
		expect(html).toContain('No view yet</span>');
		expect(html).toMatch(/<button id="locale" [^>]*><span [^>]*>en-GB<\/span>/u);
		expect(html).not.toContain('has not started');
	});

	it("titles the frame in the words of the locale shown, which the browser's languages point to before one is chosen", () => {
		expect(html).toContain('title="Pick Up"');
	});

	it("offers the description of the locale shown, in a drawer that is closed", () => {
		expect(html).toMatch(/<button [^>]*class="[^"]* description-button"[^>]*aria-expanded="false"/u);
		expect(html).toMatch(/<dialog [^>]*aria-label="Description"/u);
		expect(html).not.toMatch(/<dialog [^>]*\bopen=""/u);
		expect(html).toContain('<h3>Pick Up</h3>\n<p>Take up to three cards.</p>');
	});

	it('offers no description for an app with none', async () => {
		const none = await pageOf({ data: { ...DATA, app: { ...DATA.app, directories: { en: { ...DATA.app.directories.en!, description: ' \n' } } } } });
		expect(none).not.toMatch(/class="[^"]*\bdescription/u);
		expect(none).not.toContain('<dialog');
	});

	it('offers what was chosen for the session, in the words of the locale shown, in a drawer that is closed, and nothing where nothing was to be chosen', async () => {
		const en = { ...DATA.app.directories.en!, displayStrings: { app: 'Pick Up', agents: [], config: { handSize: { name: 'Cards in a hand' } }, agentConfigs: [] } };
		const chosen = await pageOf({ data: { ...DATA, config: { handSize: 7 }, app: { ...DATA.app, directories: { en } } } });
		expect(chosen).toMatch(/<button [^>]*class="[^"]* config-button"[^>]*aria-expanded="false"/u);
		expect(chosen).toMatch(/<dialog [^>]*aria-label="Config".*?Cards in a hand.*?7/u);
		expect(html).not.toContain('config-button');
	});

	it('keeps its data as JSON, for the tools that drive the page', () => {
		expect(html).toContain('<script type="application/json" id="room-page-data">');
		expect(html).toContain('"personIndices":[0,2]');
	});
});
