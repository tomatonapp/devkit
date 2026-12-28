/** The sessions of the rooms the server has opened, each opened once and kept, and the line each room's calls stand in. */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Effect, Fiber } from 'effect';
import { afterAll, describe, expect, it } from 'vitest';
import { seedsOf } from '@tomatonapp/session-service';
import { IN_MEMORY, openSessionDatabase } from '@tomatonapp/session-service/node';
import { pickUp } from '@tomatonapp/tomaton-v1/test';
import { openSessionInDatabase } from '../../../session_in_database.ts';
import { OpenSessions } from '../open_sessions.ts';

const folder = mkdtempSync(join(tmpdir(), 'tomaton-open-sessions-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** An artifact of a room, its directory made, with no `room.sqlite` in it. */
const artifactOf = (roomId: string) => {
	const directory = join(folder, roomId);
	mkdirSync(directory, { recursive: true });
	return { appId: 'pick-up', roomId, directory };
};

describe('OpenSessions', () => {
	it('gives the session kept for an artifact, the same each time it is asked', async () => {
		const sessions = new OpenSessions();
		const artifact = artifactOf('kept');
		const database = await Effect.runPromise(openSessionDatabase(IN_MEMORY));
		const { session } = Effect.runSync(openSessionInDatabase({ database, tomatonInput: pickUp(), agentInputs: [undefined, undefined, undefined], seeds: seedsOf({ seed: 1, actorCount: 3 }) }));
		sessions.add({ artifact, session });
		expect([Effect.runSync(sessions.sessionOf(artifact)), Effect.runSync(sessions.sessionOf(artifact))]).toEqual([session, session]);
	});

	it('opens the session of an artifact it does not hold from its room.sqlite, once, and keeps it', async () => {
		const sessions = new OpenSessions();
		const artifact = artifactOf('opened');
		const database = await Effect.runPromise(openSessionDatabase(join(artifact.directory, 'room.sqlite')));
		Effect.runSync(openSessionInDatabase({ database, tomatonInput: pickUp(), agentInputs: [undefined, undefined, undefined], seeds: seedsOf({ seed: 1, actorCount: 3 }) }));
		const first = Effect.runSync(sessions.sessionOf(artifact));
		expect(Effect.runSync(sessions.sessionOf(artifact))).toBe(first);
	});

	it('fails, keeping nothing, for an artifact with no room.sqlite', () => {
		const sessions = new OpenSessions();
		const artifact = artifactOf('none');
		const failed = Effect.runSync(Effect.flip(sessions.sessionOf(artifact)));
		expect([failed._tag, failed._tag === 'Unreadable' && failed.file]).toEqual(['Unreadable', join(artifact.directory, 'room.sqlite')]);
		expect(Effect.runSync(Effect.flip(sessions.sessionOf(artifact)))._tag).toBe('Unreadable');
	});
});

describe('OpenSessions.inLine', () => {
	it("runs a room's calls one after the other, in the order they came, even while one pauses, and a call of another room beside them", async () => {
		const sessions = new OpenSessions();
		const said: Array<string> = [];
		const say = (words: string) => Effect.sync(() => said.push(words));
		const first = sessions.inLine({ roomId: 'a', effect: say('A starts').pipe(Effect.andThen(Effect.sleep(60)), Effect.andThen(say('A ends'))) });
		const second = Effect.sleep(10).pipe(Effect.andThen(sessions.inLine({ roomId: 'a', effect: say('B runs') })));
		const beside = Effect.sleep(20).pipe(Effect.andThen(sessions.inLine({ roomId: 'b', effect: say('C runs') })));
		await Effect.runPromise(Effect.all([first, second, beside], { concurrency: 'unbounded' }));
		expect(said).toEqual(['A starts', 'C runs', 'A ends', 'B runs']);
	});

	it('gives what the call gives, and fails as it fails', async () => {
		const sessions = new OpenSessions();
		expect(await Effect.runPromise(sessions.inLine({ roomId: 'a', effect: Effect.succeed(7) }))).toBe(7);
		expect(await Effect.runPromise(Effect.flip(sessions.inLine({ roomId: 'a', effect: Effect.fail('refused') })))).toBe('refused');
	});

	it('runs a call to its end when whoever waits for it goes away, and the next call of the room waits for that end', async () => {
		const sessions = new OpenSessions();
		const said: Array<string> = [];
		const say = (words: string) => Effect.sync(() => said.push(words));
		await Effect.runPromise(
			Effect.gen(function* () {
				const waiting = yield* Effect.forkChild(sessions.inLine({ roomId: 'a', effect: say('A starts').pipe(Effect.andThen(Effect.sleep(40)), Effect.andThen(say('A ends'))) }));
				yield* Effect.sleep(10);
				yield* Fiber.interrupt(waiting);
				yield* sessions.inLine({ roomId: 'a', effect: say('B runs') });
			}),
		);
		expect(said).toEqual(['A starts', 'A ends', 'B runs']);
	});
});
