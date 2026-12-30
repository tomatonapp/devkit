/** The first line of `tomaton:start`. */
import { describe, expect, it } from 'vitest';
import { headlineOf } from '../session_words.ts';

describe('headlineOf', () => {
	it('says the app, the actors, the room and where it is kept, and whether root seeds were given, never which', () => {
		const artifact = { appId: 'lanes', roomId: 'the-room', directory: 'artifacts/lanes/the-room' };
		expect([[4_242_424_242], undefined].map((rootSeeds) => headlineOf({ names: ['Agent 1', 'Actor 2'], rootSeeds, artifact }))).toEqual([
			'lanes: Agent 1, Actor 2, root seeds given, room the-room, kept in artifacts/lanes/the-room',
			'lanes: Agent 1, Actor 2, root seeds drawn at random, room the-room, kept in artifacts/lanes/the-room',
		]);
	});
});
