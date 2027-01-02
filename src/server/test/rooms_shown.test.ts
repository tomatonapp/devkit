/** What the devkit's pages show of a room. */
import type { SceneStanding } from '@tomatonapp/session-service';
import { describe, expect, it } from 'vitest';
import { PERSON_ICON, pngDataUrlOf } from '../person_icon.ts';
import { agentActorConfigsOf, firstShownOf, listedRoomOf, namesOfActors, personIndicesOf, roomActorsOf } from '../rooms_shown.ts';

const ACTORS = [{ type: 'agent', id: '1', config: { depth: 2 } }, { type: 'person' }, { type: 'agent', id: 'unnamed', config: {} }] as const;
const AGENTS = [
	{ id: '0', name: 'Takes one' },
	{ id: '1', name: 'Careful' },
];

describe('namesOfActors and personIndicesOf', () => {
	it("name a person by their actor number, an agent by the app's name of it, or its id when the app does not name it", () => {
		expect(namesOfActors({ actors: ACTORS, agents: AGENTS })).toEqual(['Careful', 'Actor 2', 'unnamed']);
		expect(personIndicesOf(ACTORS)).toEqual([1]);
	});
});

describe('roomActorsOf', () => {
	it("gives a person their name and the devkit's icon, and an agent its number and the app's icon", () => {
		const files = new Map([['metadata/agent-icons/1.png', new Uint8Array([9])]]);
		expect(roomActorsOf({ actors: ACTORS, files })).toEqual([
			{ type: 'agent', agentNumber: 1, icon: pngDataUrlOf(new Uint8Array([9])) },
			{ type: 'person', name: 'Actor 2', icon: PERSON_ICON },
			{ type: 'agent', agentNumber: -1, icon: PERSON_ICON },
		]);
	});
});

describe('agentActorConfigsOf', () => {
	it('gives the config of each agent actor, with the number of its agent, and none of a person', () => {
		expect(agentActorConfigsOf(ACTORS)).toEqual([
			{ actorIndex: 0, agentNumber: 1, config: { depth: 2 } },
			{ actorIndex: 2, agentNumber: -1, config: {} },
		]);
	});
});

describe('firstShownOf', () => {
	const awaiting = (actorsYetToSubmit: ReadonlyArray<number>): SceneStanding => ({ scene: 1, isOver: false, activeActors: actorsYetToSubmit, isSceneReady: false, actorsYetToSubmit });

	it('is the first person the scene waits for, past the agents it waits for, or the first person, or the audience', () => {
		const people = [ACTORS[1], ACTORS[1]];
		expect(firstShownOf({ standing: awaiting([0, 1]), actors: people })).toBe(0);
		expect(firstShownOf({ standing: awaiting([1]), actors: people })).toBe(1);
		expect(firstShownOf({ standing: awaiting([0, 2]), actors: ACTORS })).toBe(1);
		expect(firstShownOf({ standing: awaiting([]), actors: ACTORS })).toBe(1);
		expect(firstShownOf({ standing: awaiting([]), actors: [ACTORS[0]] })).toBe(-1);
	});

	it('is the first person, or the audience, where nobody is waited for by a scene', () => {
		expect(firstShownOf({ actors: ACTORS })).toBe(1);
		expect(firstShownOf({ actors: [ACTORS[0]] })).toBe(-1);
	});
});

describe('listedRoomOf', () => {
	const artifact = { appId: 'pick-up', roomId: '017f22e2-79b0-7cc3-98c4-dc0c0c07398f', directory: '/rooms/pick-up/017f22e2-79b0-7cc3-98c4-dc0c0c07398f' };

	it('names who takes part, and which of them are people', () => {
		expect(listedRoomOf({ listed: { artifact, start: { appDirectory: '/app', config: {}, actors: ACTORS } }, agents: AGENTS })).toEqual({
			roomId: artifact.roomId,
			actors: [
				{ name: 'Careful', isPerson: false },
				{ name: 'Actor 2', isPerson: true },
				{ name: 'unnamed', isPerson: false },
			],
		});
	});

	it('says that a room which does not say who takes part cannot be read', () => {
		expect(listedRoomOf({ listed: { artifact, start: undefined }, agents: AGENTS })).toEqual({ roomId: artifact.roomId, message: 'it says nothing of who takes part' });
	});
});
