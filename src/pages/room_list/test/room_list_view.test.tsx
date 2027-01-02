/** The room list as it is first drawn, through the pages' router (`test/test_pages.tsx`): the rooms, and the form that opens one. */
import { describe, expect, it } from 'vitest';
import { renderPageAt } from '../../test/test_pages.tsx';
import type { RoomListData } from '../../../shared/room_list_data.ts';

const APP = { title: 'Pick <Up>', minActors: 2, maxActors: 4, agents: [{ id: '0', name: 'Takes the most', config: { fields: [], defaultConfig: {} } }], config: { fields: [], defaultConfig: {} }, configNames: { localeDirectories: { 'en-US': 'en' }, defaultLocaleDirectory: 'en', directories: {} } } as const;

/** The room list of `data`, drawn. */
const roomListOf = async (data: Partial<RoomListData>): Promise<string> =>
	(await renderPageAt({ path: '/', responses: { '/api/rooms': { status: 200, body: { app: APP, appId: 'pick-up', rooms: [], roomsFolder: '/r', maxRootSeed: 4294967295, ...data } } } })).html;

describe('RoomList', () => {
	it('lists each room with who takes part and which are people, each a link to its room, every text as text', async () => {
		const html = await roomListOf({
			rooms: [{ roomId: 'r1', actors: [{ name: '<b>Ann</b>', isPerson: true }, { name: 'Takes the most', isPerson: false }] }],
			roomsFolder: '/rooms/pick-up',
		});
		expect(html).toMatch(/<h1 [^>]*>Pick &lt;Up&gt;<\/h1>/u);
		expect(html).toMatch(/<ul id="rooms" [^>]*><li [^>]*><a [^>]*href="\/pick-up\/room\/r1"[^>]*><span [^>]*>Room r1<\/span>/u);
		expect(html).toMatch(/&lt;b&gt;Ann&lt;\/b&gt;<span class="[^"]* kind"[^>]*data-variant="info"[^>]*><span dir="ltr"[^>]*>person<\/span>/u);
		expect(html).toMatch(/Takes the most<span class="[^"]* kind"[^>]*data-variant="neutral"[^>]*><span dir="ltr"[^>]*>agent<\/span>/u);
		expect(html).toContain('each room is an artifact in /rooms/pick-up');
	});

	it('says why a room cannot be read', async () => {
		expect(await roomListOf({ rooms: [{ roomId: 'r2', message: 'broken' }] })).toContain('cannot be read: broken');
	});

	it('has a form with a choice of how many take part, a person or an agent for each place shown, and root seeds left empty for root seeds drawn at random', async () => {
		const html = await roomListOf({});
		expect(html).toMatch(/<p [^>]*id="rooms"[^>]*>No room yet.<\/p>/u);
		expect(html).toMatch(/<button id="actor-count" [^>]*role="combobox"[^>]*><span [^>]*>2<\/span>/u);
		expect(html.match(/class="place"/g)).toHaveLength(2);
		expect(html.match(/>Who is actor \d<\/label>/gu)).toEqual(['>Who is actor 1</label>', '>Who is actor 2</label>']);
		expect(html.match(/role="combobox"[^>]*><span [^>]*>A person<\/span>/gu)).toHaveLength(1);
		expect(html.match(/role="combobox"[^>]*><span [^>]*>Agent: Takes the most<\/span>/gu)).toHaveLength(1);
		expect(html).toMatch(/<input [^>]*id="root-seeds" [^>]*placeholder="drawn at random"/u);
		expect(html).toContain('each a whole number from 0 to 4294967295');
		expect(html).toContain('<form id="new-room">');
		expect(html).toMatch(/<button type="submit" [^>]*data-variant="primary"[^>]*>.*?Open the room<\/span>/u);
		expect(html).toContain('<div id="refusal" role="alert"></div>');
	});

	it('asks no name of a person: the devkit names each by their actor number', async () => {
		expect(await roomListOf({})).not.toContain('takes part under');
	});

	it("asks for an async app's length, its longest unless changed, and its countdown, 5 seconds unless changed, and a sync app's form asks for neither", async () => {
		const html = await roomListOf({ app: { ...APP, type: 'async', sessionSeconds: { min: 10, max: 20 } } });
		expect(html).toMatch(/<input [^>]*id="session-seconds" [^>]*value="20"/u);
		expect(html).toContain('A whole number from 10 to 20.');
		expect(html).toMatch(/<input [^>]*id="countdown-seconds" [^>]*value="5"/u);
		expect(await roomListOf({ app: { ...APP, type: 'sync' } })).not.toMatch(/session-seconds|countdown-seconds/u);
	});

	it('has the form of the config of the app, and one beside each agent, and none where there is nothing to choose', async () => {
		const agent = { id: '0', name: 'Takes the most', config: { fields: [{ name: 'depth', kind: 'integer', minimum: 1, maximum: 3 }], defaultConfig: { depth: 2 } } } as const;
		const config = { fields: [{ name: 'answering', kind: 'boolean' }], defaultConfig: { answering: true } } as const;
		const directories = { en: { config: { answering: { name: 'A draw may be answered' } }, agentConfigs: [{ depth: { name: 'Looks ahead' } }] } };
		const html = await roomListOf({ app: { ...APP, type: 'sync', agents: [agent], config, configNames: { ...APP.configNames, directories } } });
		expect(html).toMatch(/<div id="app-config" class="config" role="group" aria-label="Config of the app">.*?A draw may be answered/u);
		expect(html.match(/class="config"[^>]*aria-label="Config of actor \d"/gu)).toEqual(['class="config" role="group" aria-label="Config of actor 2"']);
		expect(html).toMatch(/Looks ahead.*?<input [^>]*id="actor-1-config-depth" [^>]*value="2"/u);
		expect(await roomListOf({})).not.toContain('class="config"');
	});

	it('says the app cannot be read, and offers no form then', async () => {
		const html = await roomListOf({ app: { message: 'manifest.json: is missing' } });
		expect(html).toContain('The app cannot be read: manifest.json: is missing');
		expect(html).not.toContain('<form');
	});
});
