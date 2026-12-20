/** Where a session stands, in words. */
import { describe, expect, it } from 'vitest';
import { namesInWords, nameOfActor, standingInWords } from '../standing.ts';

describe('standingInWords', () => {
	const names = ['Ann', 'Bo', 'Cy'];

	it('says the scene and whom it waits for', () => {
		expect(standingInWords({ names, scene: 4, awaitedActors: [0, 2], result: undefined, failed: undefined })).toBe('Scene 4, waiting for Ann and Cy');
		expect(standingInWords({ names, scene: 1, awaitedActors: [], result: undefined, failed: undefined })).toBe('Scene 1, waiting for nobody');
	});

	it("says a session is over with each actor's score", () => {
		expect(standingInWords({ names, scene: 9, awaitedActors: [], result: [3, 7, 1], failed: undefined })).toBe('Over: Ann 3, Bo 7, Cy 1');
	});

	it('says a session that failed is over, the scene it stopped in, and that it has no result', () => {
		expect(standingInWords({ names, scene: 4, awaitedActors: [], result: undefined, failed: { scene: 3 } })).toBe('Failed in scene 3: over, with no result');
	});
});

describe('namesInWords and nameOfActor', () => {
	it('join names, and name an actor the names do not have by index', () => {
		expect(namesInWords(['Ann', 'Bo', 'Cy'])).toBe('Ann, Bo and Cy');
		expect(nameOfActor({ names: ['Ann'], actorIndex: 3 })).toBe('actor 3');
	});
});
