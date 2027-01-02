/** What was chosen for a session, on its room page: whose each config is, in the words of the locale shown. */
import { describe, expect, it } from 'vitest';
import type { SyncRoomPageData } from '../../../shared/room_page_data.ts';
import { roomConfigsOf } from '../config_drawer.tsx';

const ENGLISH = { handSize: { name: 'Cards in a hand' } };
const JAPANESE = { handSize: { name: '手札の枚数' } };
const AGENT = { depth: { name: 'Looks ahead' } };
const directoryOf = (config: typeof ENGLISH) => ({ displayStrings: { app: 'Pick Up', agents: [], config, agentConfigs: [{}, AGENT] }, appStrings: {}, description: '' });

const DATA: SyncRoomPageData = {
	type: 'sync',
	roomId: 'r1',
	appId: 'pick-up',
	title: 'Pick Up',
	names: ['Actor 1', 'Careful', 'Takes one'],
	personIndices: [0],
	actors: [],
	app: { localeDirectories: { 'en-US': 'en', 'ja-JP': 'ja' }, defaultLocaleDirectory: 'en', directories: { en: directoryOf(ENGLISH), ja: directoryOf(JAPANESE) } },
	config: { handSize: 7 },
	agentActorConfigs: [
		{ actorIndex: 1, agentNumber: 1, config: { depth: 2 } },
		{ actorIndex: 2, agentNumber: 0, config: {} },
	],
	frameAddress: 'http://localhost:5182/',
	picturesAddress: 'http://localhost:5182/metadata/images/',
	firstShown: 0,
	isSessionOver: false,
	hasRevealedViews: false,
};

describe('roomConfigsOf', () => {
	it('gives the config of the app and of each agent actor that has one, each with the names of its own fields', () => {
		expect(roomConfigsOf({ data: DATA, locale: 'en-US' })).toEqual([
			{ ofWhom: 'The app', config: { handSize: 7 }, names: ENGLISH },
			{ ofWhom: 'Actor 2: Careful', config: { depth: 2 }, names: AGENT },
		]);
		expect(roomConfigsOf({ data: DATA, locale: 'ja-JP' })[0]?.names).toEqual(JAPANESE);
	});

	it('gives none for a session nothing was to be chosen for', () => {
		expect(roomConfigsOf({ data: { ...DATA, config: {}, agentActorConfigs: [] }, locale: 'en-US' })).toEqual([]);
	});
});
