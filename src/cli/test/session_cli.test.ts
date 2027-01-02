/**
 * The command line that keeps a room's session as an artifact: the programs
 * `tomaton:start`, `tomaton:continue`, `tomaton:view` and `tomaton:record`.
 *
 * It ends the process with an exit code, so it is tested as it is used: run
 * as a program, on files written for the test. Each action is sent by a
 * process of its own, so the session is opened from its artifact every time.
 * The app is Pick Up, in the folder `pick-up`, which is its app id.
 */
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { agentActor, type TomatonAction, type SessionRecord, type Seeds } from '@tomatonapp/session-service';
import { allAtOnce, type Draft, ownNumber, pickUp, take, type TestApp, wholeAppOf } from '@tomatonapp/tomaton-app/test';
import { Effect } from 'effect';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { openArtifactSession } from '../../artifacts/artifacts.ts';
import { agentPastTheLimit, changedPickUp, everyoneActive } from '../../test/changed_apps.ts';
import { rootSeedsFrom, rootSeedsOf, secretLineFrom } from '../../test/root_seeds.ts';
import { recordStraightThrough } from '../../test/straight_through.ts';
import { writeApp } from '../../test/test_app.ts';
import type { SessionCommand } from '../session_cli.ts';

// A test runs several programs one after another, each of which loads the devkit anew, which takes a loaded computer about a second.
vi.setConfig({ testTimeout: 20_000 });

const USAGE = [
	'usage: npm run tomaton:start -- <app folder> <actor>... [--config <config as JSON>] [--session-seconds <n>] [--seed <root seeds>] [--artifacts <dir>]',
	'       npm run tomaton:continue -- <room id> <actor index> <action as JSON> [--artifacts <dir>]',
	'       npm run tomaton:view -- <room id> <actor index | audience | revealed> [--artifacts <dir>]',
	'       npm run tomaton:record -- <room id> [--artifacts <dir>]',
	'',
].join('\n');

/** The folder of the tests' app, whose name is its app id. */
const APP_ID = 'pick-up';
/** The folder of another app with the same rules. */
const OTHER_APP_ID = 'another-pick-up';
/** The folder of Pick Up with everyone active at once: an agent then submits while the scene waits for a person. */
const EVERYONE_ACTIVE = 'everyone-active';
/** The folder of Own Number, which has revealed views. */
const OWN_NUMBER = 'own-number';
/** The folder of Pick Up whose agent 1 chooses an action past a limit of `Action`. */
const PAST_THE_LIMIT = 'past-the-limit';
/** The folder of Pick Up whose record is long. */
const LONG_RECORD = 'long-record';
/** The folder of an app whose rules have a mistake, in `main.json`. */
const INVALID = 'invalid';
/** The folder of All at Once, which has configs to choose. */
const ALL_AT_ONCE = 'all-at-once';
/** What a room id is written as, to find one in what the command prints. */
const ROOM_ID = '[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
/** A room id no test opens. */
const NO_ROOM_ID = '017f22e2-79b0-7cc3-98c4-dc0c0c07398f';
/** The words of a room id that is not one, refused before it is joined to a path. */
const notARoomId = (written: string): string => `"${written}" is not a room id: a room id is a UUID version 7, given in full and in lowercase, such as 017f22e2-79b0-7cc3-98c4-dc0c0c07398f`;

/** Pick Up's agent that takes one card, by its number. */
const TAKES = '0';
/** Pick Up's agent whose rules fail, by its number. */
const FAILS = '1';

let folder: string;

/** Writes `app` in the folder `appId` of the test's folder, with no more than a session is run from: its manifest and its `schema/`. */
const writeRules = ({ appId, app }: { readonly appId: string; readonly app: TestApp }): void =>
	writeApp({ directory: join(folder, appId), files: new Map([...wholeAppOf(app)].filter(([file]) => file === 'manifest.json' || file.startsWith('schema/'))) });

/** Pick Up whose `isOver` gives a number. */
const invalidApp = (): TestApp => changedPickUp(({ main }: Draft) => (main.extractors.isOver.expression = '1'));

/** Pick Up whose cards have suits of 20,000 characters: a record holds the cards of each view, so a session of six scenes has one longer than a pipe holds. */
const longRecordApp = (): TestApp =>
	changedPickUp(({ initialContext }: Draft) => {
		for (const card of initialContext.deck) {
			card.suit = 'hearts'.padEnd(20_000, '.');
		}
	});

beforeAll(() => {
	folder = mkdtempSync(join(tmpdir(), 'tomaton-artifacts-'));
	writeRules({ appId: APP_ID, app: pickUp() });
	writeRules({ appId: OTHER_APP_ID, app: pickUp() });
	writeRules({ appId: EVERYONE_ACTIVE, app: everyoneActive() });
	writeRules({ appId: OWN_NUMBER, app: ownNumber() });
	writeRules({ appId: PAST_THE_LIMIT, app: agentPastTheLimit() });
	writeRules({ appId: LONG_RECORD, app: longRecordApp() });
	writeRules({ appId: ALL_AT_ONCE, app: allAtOnce() });
	writeRules({ appId: INVALID, app: invalidApp() });
});
afterAll(() => {
	rmSync(folder, { recursive: true, force: true });
});

/** The path of the program of `command`. */
const programOf = (command: SessionCommand): string => fileURLToPath(new URL(`../session_${command}.ts`, import.meta.url));

/** The environment a program is run in, as if typed in the test's folder: `npm run` sets INIT_CWD to where the command was typed, and the paths given are meant from there. */
const environment = () => ({ ...process.env, INIT_CWD: folder, NODE_NO_WARNINGS: '1' });

/** Runs the program of `command` with what was typed after it, as if typed in the test's folder. */
const run = (command: SessionCommand, ...typed: ReadonlyArray<string>) => {
	const result = spawnSync(process.execPath, [programOf(command), ...typed], { encoding: 'utf8', env: environment() });
	return { exitCode: result.status, out: result.stdout, err: result.stderr };
};

let artifactDirectories = 0;
/** An artifact directory no test has used yet, in the test's folder. It does not exist yet. */
const newArtifactDirectory = (): string => `artifacts-${++artifactDirectories}`;

/** A room `tomaton:start` opened: the artifact directory it was given, the room id it printed, and the directory of the room's artifact, as it printed it. */
interface StartedRoom {
	readonly artifactDirectory: string;
	readonly roomId: string;
	readonly directory: string;
}

/** The room the first line `tomaton:start` printed names, opened in `artifactDirectory`. Fails the test when the line names none. */
const roomOfHeadline = ({ out, artifactDirectory }: { readonly out: string; readonly artifactDirectory: string }): StartedRoom => {
	const found = new RegExp(`, room (${ROOM_ID}), kept in (\\S+)$`).exec(out.split('\n')[0] ?? '');
	expect(found).not.toBeNull();
	return { artifactDirectory, roomId: found?.[1] ?? '', directory: found?.[2] ?? '' };
};

/** What is typed after `--seed` for the root seeds of the seeds `seedsOf` makes from `seed` for `actorCount` actors: so a test names its session by one number. */
const typedRootSeeds = (given: { readonly seed: number; readonly actorCount: number }): string => rootSeedsFrom(given).join(',');

/** Starts a session of Pick Up, or of the app in `appFolder`, with a person as actor 0 and the agent as actor 1, from the root seeds of `seed`, in `artifactDirectory` (one of its own unless given), and gives the room. */
const started = ({ seed = 1, artifactDirectory = newArtifactDirectory(), appFolder = APP_ID }: { readonly seed?: number; readonly artifactDirectory?: string; readonly appFolder?: string } = {}): StartedRoom => {
	const { exitCode, out } = run('start', appFolder, 'person', TAKES, '--seed', typedRootSeeds({ seed, actorCount: 2 }), '--artifacts', artifactDirectory);
	expect(exitCode).toBe(0);
	return roomOfHeadline({ out, artifactDirectory });
};
/** Sends one action of the person in a room: `tomaton:continue` with what is typed after the room id. */
const continued = ({ room, typed }: { readonly room: StartedRoom; readonly typed: ReadonlyArray<string> }) => run('continue', room.roomId, ...typed, '--artifacts', room.artifactDirectory);
const fileIn = ({ room, file }: { readonly room: StartedRoom; readonly file: string }): string => readFileSync(join(folder, room.directory, file), 'utf8');

/** The person's first take, which leaves the agent three cards to take one of, and their last, which takes the two the agent leaves and ends the session. */
const FIRST_TAKE: TomatonAction = take(3);
const LAST_TAKE: TomatonAction = take(2);
/** Each as it is typed. */
const FIRST_TAKE_TYPED = JSON.stringify(FIRST_TAKE);
const LAST_TAKE_TYPED = JSON.stringify(LAST_TAKE);

/** `tomaton:record` for a room: its record so far, as JSON Lines. */
const recorded = (room: StartedRoom) => run('record', room.roomId, '--artifacts', room.artifactDirectory);

/** A room's record so far, as `tomaton:record` prints it. */
const recordTextOf = (room: StartedRoom): string => recorded(room).out;

/** The lines of a room's record so far. */
const recordOf = (room: StartedRoom): SessionRecord => recordTextOf(room).trimEnd().split('\n').map((line) => JSON.parse(line));

/** The type of each line of a room's record, in order. */
const lineTypesIn = (room: StartedRoom): ReadonlyArray<string> => recordOf(room).map((line) => line.type);

/** The seeds of a room's session, from the `secret` line its record ends with once the session is over. */
const seedsOfEnded = (room: StartedRoom): Seeds | undefined => {
	const secret = recordOf(room).at(-1);
	return secret?.type === 'secret' ? secret : undefined;
};

/** The agent of each agent actor of a room, by actor index, as the JSON its database keeps. */
const agentsOf = (room: StartedRoom): ReadonlyArray<readonly [number, unknown]> =>
	Effect.runSync(openArtifactSession({ artifact: { appId: APP_ID, roomId: room.roomId, directory: join(folder, room.directory) } }))
		.database.select({ actorIndex: agentActor.actorIndex, agent: agentActor.agent })
		.from(agentActor)
		.all()
		.map(({ actorIndex, agent }) => [actorIndex, agent] as const)
		.sort(([first], [second]) => first - second);

/** The record, as JSON Lines, of the same session of a person and an agent proceeded straight through: the person sends `actions`, one after another. */
const proceededStraightThrough = ({ seed, actions }: { readonly seed: number; readonly actions: ReadonlyArray<TomatonAction> }): Promise<string> =>
	recordStraightThrough({ app: pickUp(), agentNumbers: [undefined, 0], seed, actions });

describe('tomaton:start', () => {
	it('starts the session, has the agents send until it waits for the person, says so with the root seeds given, the room id and the directory it is kept in, and exits with 0', () => {
		const artifactDirectory = newArtifactDirectory();
		const { exitCode, out } = run('start', APP_ID, TAKES, 'person', '--seed', typedRootSeeds({ seed: 1, actorCount: 2 }), '--artifacts', artifactDirectory);
		expect(exitCode).toBe(0);
		const lines = out.trimEnd().split('\n');
		expect(lines[0]).toMatch(new RegExp(`^${APP_ID}: Agent 1, Actor 2, root seeds given, room (${ROOM_ID}), kept in ${artifactDirectory}/${APP_ID}/\\1$`));
		expect(lines).toContain('applied: actor 0 (Agent 1) {"count":1}');
		expect(lines).toContain('scene 2');
		expect(lines).toContain('waiting for actor 1 (Actor 2)');
		expect(lines.some((line) => line.startsWith('  info: {"isCurrentActor":true,"deckSize":5,'))).toBe(true);
	});

	it('keeps the session as an artifact: artifact.json, the folder of the app as an absolute path and each actor as typed, and room.sqlite, which holds the record of the same session proceeded straight through', async () => {
		const room = started({ seed: 3 });
		expect(readdirSync(join(folder, room.directory)).sort()).toEqual(['artifact.json', 'room.sqlite']);
		expect(JSON.parse(fileIn({ room, file: 'artifact.json' }))).toEqual({ appDirectory: join(folder, APP_ID), config: {}, actors: [{ type: 'person' }, { type: 'agent', id: TAKES, config: {} }] });
		expect(recordTextOf(room)).toBe(await proceededStraightThrough({ seed: 3, actions: [] }));
	});

	it('draws the root seeds at random when none are typed, so every seed is drawn on its own, and says so', () => {
		const artifactDirectory = newArtifactDirectory();
		const { exitCode, out } = run('start', APP_ID, TAKES, TAKES, TAKES, '--artifacts', artifactDirectory);
		expect(exitCode).toBe(0);
		expect(out.split('\n')[0]).toMatch(new RegExp(`^${APP_ID}: Agent 1, Agent 2, Agent 3, root seeds drawn at random, room ${ROOM_ID}, kept in `));
		const seeds = seedsOfEnded(roomOfHeadline({ out, artifactDirectory }));
		expect([seeds?.sessionSeed.length, seeds?.orderSeed.length, seeds?.actorSeeds.map((seed) => seed.length)]).toEqual([4, 4, [4, 4, 4]]);
	});

	it('gives each new room a room id of its own, which sorts after the ids of the rooms opened before it, and keeps it in the folder of its app', () => {
		const artifactDirectory = newArtifactDirectory();
		const [first, second] = [started({ artifactDirectory }), started({ artifactDirectory })];
		expect(second.roomId > first.roomId).toBe(true);
		expect(readdirSync(join(folder, artifactDirectory))).toEqual([APP_ID]);
		expect(readdirSync(join(folder, artifactDirectory, APP_ID)).sort()).toEqual([first.roomId, second.roomId]);
	});

	it('keeps the rooms of each app in a folder named for the folder of the app, beside the folders of other apps', () => {
		const artifactDirectory = newArtifactDirectory();
		started({ artifactDirectory });
		const { exitCode, out } = run('start', OTHER_APP_ID, TAKES, TAKES, TAKES, '--artifacts', artifactDirectory);
		expect(exitCode).toBe(0);
		expect(roomOfHeadline({ out, artifactDirectory }).directory).toMatch(new RegExp(`^${artifactDirectory}/${OTHER_APP_ID}/${ROOM_ID}$`));
		expect(readdirSync(join(folder, artifactDirectory)).sort()).toEqual([APP_ID, OTHER_APP_ID].sort());
	});

	it('gives the same agent to several actors, and the same session for the same root seeds', () => {
		const [first, again] = [started({ seed: 4 }), started({ seed: 4 })];
		expect(recordTextOf(again)).toBe(recordTextOf(first));
	});

	it('proceeds the whole session when every actor is an agent, says what the tomaton applied and how it ended, and exits with 0', () => {
		const artifactDirectory = newArtifactDirectory();
		const { exitCode, out, err } = run('start', APP_ID, TAKES, TAKES, TAKES, TAKES, '--artifacts', artifactDirectory);
		expect([exitCode, err]).toEqual([0, '']);
		const lines = out.trimEnd().split('\n');
		expect(lines[0]).toMatch(new RegExp(`^${APP_ID}: Agent 1, Agent 2, Agent 3, Agent 4, root seeds drawn at random, room ${ROOM_ID}, kept in `));
		// One after another they take a card each, and the sixth leaves the deck empty and ends the session.
		expect(lines.filter((line) => line.startsWith('applied: '))).toEqual([0, 1, 2, 3, 0, 1].map((actorIndex) => `applied: actor ${actorIndex} (Agent ${actorIndex + 1}) {"count":1}`));
		expect(lines.at(-1)).toMatch(/^session over after 6 scenes: result \d+ \d+ \d+ \d+$/);
		expect(lineTypesIn(roomOfHeadline({ out, artifactDirectory })).slice(-2)).toEqual(['end', 'secret']);
	});

	it('gives each actor the agent of its own number, in the order the numbers are given', () => {
		const artifactDirectory = newArtifactDirectory();
		const { out } = run('start', APP_ID, 'person', TAKES, FAILS, TAKES, '--artifacts', artifactDirectory);
		const [takes, fails] = JSON.parse(JSON.stringify(pickUp())).agents;
		expect(agentsOf(roomOfHeadline({ out, artifactDirectory }))).toEqual([
			[1, takes.agent],
			[2, fails.agent],
			[3, takes.agent],
		]);
	});

	it('starts the record with the views of the start and, when the agents take it to its end, ends it with its seeds right after the end', () => {
		const artifactDirectory = newArtifactDirectory();
		const room = roomOfHeadline({ out: run('start', APP_ID, TAKES, TAKES, TAKES, '--seed', typedRootSeeds({ seed: 7, actorCount: 3 }), '--artifacts', artifactDirectory).out, artifactDirectory });
		const lines = recordOf(room);
		expect(lines[0]?.type).toBe('start');
		expect(lines.at(-2)).toEqual({ type: 'end', scenes: 6, result: expect.any(Array) });
		expect(lines.at(-1)).toEqual({ type: 'secret', sessionSeed: [7, 0, 0, 0], orderSeed: [7, 1, 0, 0], actorSeeds: [[7, 2, 0, 0], [7, 2, 1, 0], [7, 2, 2, 0]] });
		expect(lines.filter((line) => line.type === 'secret')).toHaveLength(1);
	});

	it('holds no seed in the record while a person takes part', () => {
		const room = started({ seed: 3 });
		expect(lineTypesIn(room)).toEqual(['start']);
		continued({ room, typed: ['0', FIRST_TAKE_TYPED] });
		expect(lineTypesIn(room)).toEqual(['start', 'scene', 'scene']);
	});

	it('gives the same session again for the same root seeds, and another for others', () => {
		/** What `tomaton:start` prints for a session of four agents after its first line, which names the room: every action the tomaton applied, and how the session ended. */
		const proceededWith = (seed: number) =>
			run('start', APP_ID, ...Array.from({ length: 4 }, () => TAKES), '--seed', typedRootSeeds({ seed, actorCount: 4 }), '--artifacts', newArtifactDirectory()).out.split('\n').slice(1).join('\n');
		const [first, again, other] = [proceededWith(7), proceededWith(7), proceededWith(8)];
		expect(again).toBe(first);
		expect(other).not.toBe(first);
	});

	it('takes the options before the folder of the app and the actors as well as after', () => {
		const artifactDirectory = newArtifactDirectory();
		expect(run('start', '--seed', typedRootSeeds({ seed: 7, actorCount: 3 }), '--artifacts', artifactDirectory, APP_ID, TAKES, TAKES, TAKES).out.split('\n')[0]).toMatch(
			new RegExp(`^${APP_ID}: Agent 1, Agent 2, Agent 3, root seeds given, room ${ROOM_ID}, kept in ${artifactDirectory}/`),
		);
	});

	it('cuts the seeds from the root seeds typed, four for each seed, in order, spaces around the commas or not', () => {
		const rootSeeds = Array.from({ length: 20 }, (_, place) => 4_000_000_000 + place);
		const artifactDirectory = newArtifactDirectory();
		const room = roomOfHeadline({ out: run('start', APP_ID, TAKES, TAKES, TAKES, '--seed', rootSeeds.join(' , '), '--artifacts', artifactDirectory).out, artifactDirectory });
		const seeds = seedsOfEnded(room);
		expect(seeds === undefined ? [] : rootSeedsOf(seeds)).toEqual(rootSeeds);
	});

	it('refuses root seeds that are not four for each seed of the session, says how many it takes, exits with 1, and writes nothing', () => {
		const artifactDirectory = newArtifactDirectory();
		for (const typed of ['1', typedRootSeeds({ seed: 1, actorCount: 3 }), `${typedRootSeeds({ seed: 1, actorCount: 2 })},5`]) {
			const { exitCode, out, err } = run('start', APP_ID, 'person', TAKES, '--seed', typed, '--artifacts', artifactDirectory);
			expect([exitCode, out]).toEqual([1, '']);
			expect(err).toMatch(/^refused: a session of 2 actors has 4 seeds of 4 numbers, so 16 root seeds, and (1 was|20 were|17 were) given\n$/);
		}
		expect(existsSync(join(folder, artifactDirectory))).toBe(false);
	});

	it("says which agent failed when one gives an action past a limit of the app's, and exits with 1: a session among agents is never left waiting with nobody to send", () => {
		const artifactDirectory = newArtifactDirectory();
		const { exitCode, out, err } = run('start', PAST_THE_LIMIT, '1', '1', '--artifacts', artifactDirectory);
		expect(exitCode).toBe(1);
		expect(err).toMatch(/^the agent of actor 0 failed at extractors\.action: [^]*count/u);
		expect(out.trimEnd().split('\n').slice(1)).toEqual(['session failed in scene 1: over, with no result']);
		expect(lineTypesIn(roomOfHeadline({ out, artifactDirectory }))).toEqual(['start', 'failed', 'secret']);
	});

	it.each([
		['fewer', ['person'], 1],
		['more', ['person', 'person', TAKES, TAKES, TAKES], 5],
	] as const)('writes nothing when there are %s actors than the app takes, and exits with 1', (_label, actors, actorCount) => {
		const artifactDirectory = newArtifactDirectory();
		expect(run('start', APP_ID, ...actors, '--artifacts', artifactDirectory)).toEqual({ exitCode: 1, out: '', err: `refused: this app takes 2 to 4 actors, not ${actorCount}\n` });
		expect(existsSync(join(folder, artifactDirectory))).toBe(false);
	});

	it('writes nothing for an agent the app does not have, and exits with 1', () => {
		const artifactDirectory = newArtifactDirectory();
		expect(run('start', APP_ID, TAKES, '2', '--artifacts', artifactDirectory)).toEqual({ exitCode: 1, out: '', err: 'refused: this app has no agent 2: its agents are numbered from 0 to 1\n' });
		expect(existsSync(join(folder, artifactDirectory))).toBe(false);
	});

	it('writes nothing when the app has a mistake, says which file, where in it and what is wrong, and exits with 1', () => {
		const artifactDirectory = newArtifactDirectory();
		const { exitCode, out, err } = run('start', INVALID, TAKES, TAKES, '--artifacts', artifactDirectory);
		expect([exitCode, out]).toEqual([1, '']);
		expect(err).toMatch(/schema\/main\.json[^]*extractors\.isOver/u);
		expect(existsSync(join(folder, artifactDirectory))).toBe(false);
	});

	it('writes nothing when there is no such folder, says which, and exits with 1', () => {
		const artifactDirectory = newArtifactDirectory();
		const { exitCode, out, err } = run('start', 'nowhere', TAKES, TAKES, '--artifacts', artifactDirectory);
		expect([exitCode, out, err]).toEqual([1, '', 'nowhere: cannot be read (there is no such folder)\n']);
		expect(existsSync(join(folder, artifactDirectory))).toBe(false);
	});

	it('keeps the room all the same when the agents fail, with what was applied before and the failure that ended the session, says that it failed, then why, and exits with 1', () => {
		const artifactDirectory = newArtifactDirectory();
		const { exitCode, out, err } = run('start', APP_ID, TAKES, FAILS, TAKES, '--artifacts', artifactDirectory);
		expect(exitCode).toBe(1);
		expect(err).toMatch(/^the agent of actor 1 failed at states\.start\.assigns\[0\]\.value: /);
		expect(out.split('\n').filter((line) => line.startsWith('applied: '))).toHaveLength(1);
		expect(out.trimEnd().split('\n').at(-1)).toBe('session failed in scene 2: over, with no result');
		expect(lineTypesIn(roomOfHeadline({ out, artifactDirectory }))).toEqual(['start', 'scene', 'failed', 'secret']);
	});

	it("opens the session with the app's config and each agent actor's own, the defaults where none is typed, and keeps them", () => {
		const artifactDirectory = newArtifactDirectory();
		const config = { sceneCount: 1, startingScore: 'own-index', isAnyNumberAdded: true };
		const { exitCode, out } = run('start', ALL_AT_ONCE, TAKES, TAKES, '{"greatestNumber":1}', '--config', JSON.stringify(config), '--artifacts', artifactDirectory);
		expect([exitCode, out.trimEnd().split('\n').at(-1)]).toEqual([0, expect.stringMatching(/^session over after 1 scenes: result \d 2$/u)]);
		expect(JSON.parse(fileIn({ room: roomOfHeadline({ out, artifactDirectory }), file: 'artifact.json' }))).toMatchObject({
			config,
			actors: [{ type: 'agent', id: TAKES, config: { greatestNumber: 5 } }, { type: 'agent', id: TAKES, config: { greatestNumber: 1 } }],
		});
	});

	it.each<readonly [string, ReadonlyArray<string>, RegExp]>([
		['the app', [TAKES, TAKES, '--config', '{"sceneCount":1}'], /^refused: the config of the app does not fit: startingScore: /u],
		['an agent actor', [TAKES, TAKES, '{"greatestNumber":9}'], /^refused: the config of actor 1 does not fit: greatestNumber: /u],
	])('writes nothing when the config of %s does not fit, says why, and exits with 1', (_label, typed, words) => {
		const artifactDirectory = newArtifactDirectory();
		const { exitCode, out, err } = run('start', ALL_AT_ONCE, ...typed, '--artifacts', artifactDirectory);
		expect([exitCode, out, existsSync(join(folder, artifactDirectory))]).toEqual([1, '', false]);
		expect(err).toMatch(words);
	});

	it.each<readonly [string, ReadonlyArray<string>, string]>([
		['no actor is given', [APP_ID], "give the app's folder, then `person` or the number of an agent for each actor"],
		['an actor is neither', [APP_ID, 'takes', TAKES], '"takes" is no actor: an actor is `person`, or the number of an agent, from 0'],
		['an agent is written with a path', [APP_ID, '../0', TAKES], '"../0" is no actor: an actor is `person`, or the number of an agent, from 0'],
		['an option is not known', [APP_ID, TAKES, '--fast'], 'there is no option --fast'],
		['a config is typed beside a person', [APP_ID, 'person', '{}'], "{} is beside no agent: an agent actor's config is given once, right after the agent's number"],
		['a config is typed twice', [APP_ID, TAKES, '{}', '{}'], "{} is beside no agent: an agent actor's config is given once, right after the agent's number"],
		['`--seed` has no root seeds', [APP_ID, TAKES, '--seed'], ROOT_SEEDS_NEEDED],
		['`--seed` has a root seed that is not a whole number', [APP_ID, TAKES, '--seed', '1,x,3'], ROOT_SEEDS_NEEDED],
		['`--seed` has an empty root seed', [APP_ID, TAKES, '--seed', '1,,3'], ROOT_SEEDS_NEEDED],
		['`--seed` has a root seed of more than 32 bits', [APP_ID, TAKES, '--seed', '1,4294967296'], ROOT_SEEDS_NEEDED],
		['`--seed` has a negative root seed', [APP_ID, TAKES, '--seed', '-1'], ROOT_SEEDS_NEEDED],
		['`--artifacts` has no directory', [APP_ID, TAKES, '--artifacts'], '--artifacts needs the name of a directory'],
	])('says how to use it when %s, and exits with 2', (_label, typed, reason) => {
		expect(run('start', ...typed)).toEqual({ exitCode: 2, out: '', err: `${reason}\n${USAGE}` });
	});

	it.each<readonly [string, ReadonlyArray<string>, string]>([
		['the config of an agent actor', [APP_ID, TAKES, '{greatestNumber: 2}'], 'the config of actor 0 is not JSON: '],
		['what follows `--config`', [APP_ID, TAKES, '--config'], 'the config of the app is not JSON: '],
	])('says how to use it when %s is not JSON, and exits with 2', (_label, typed, reason) => {
		const { exitCode, err } = run('start', ...typed);
		expect([exitCode, err.startsWith(reason), err.endsWith(USAGE)]).toEqual([2, true, true]);
	});
});

/** What `tomaton:start` says when what is typed after `--seed` is not root seeds. */
const ROOT_SEEDS_NEEDED = '--seed needs root seeds: whole numbers from 0 to 4294967295, separated by commas, four for each seed of the session';

/** Room ids that are not room ids, each refused before it is joined to a path: a number, a path, a room id inside a path, in capitals, cut short. */
const NOT_ROOM_IDS = ['1', '..', `../${NO_ROOM_ID}`, `${APP_ID}/${NO_ROOM_ID}`, NO_ROOM_ID.toUpperCase(), NO_ROOM_ID.slice(0, 8)];

describe('tomaton:continue', () => {
	it("submits the person's action, proceeds the session with its agents, says what the tomaton applied and where the session stands, and exits with 0", () => {
		const { exitCode, out } = continued({ room: started(), typed: ['0', FIRST_TAKE_TYPED] });
		expect(exitCode).toBe(0);
		const lines = out.trimEnd().split('\n');
		expect(lines.filter((line) => line.startsWith('applied: '))).toEqual(['applied: actor 0 (Actor 1) {"count":3}', 'applied: actor 1 (Agent 2) {"count":1}']);
		expect(lines).toContain('waiting for actor 0 (Actor 1)');
		expect(lines.some((line) => line.startsWith('  info: {"isCurrentActor":true,"deckSize":2,'))).toBe(true);
	});

	it('says how the session ended once it is over', () => {
		const room = started();
		continued({ room, typed: ['0', FIRST_TAKE_TYPED] });
		const { exitCode, out } = continued({ room, typed: ['0', LAST_TAKE_TYPED] });
		expect(exitCode).toBe(0);
		expect(out.trimEnd().split('\n').at(-1)).toMatch(/^session over after 3 scenes: result \d+ \d+$/);
	});

	it("ends the record with the seeds, right after the end, once the person's last action ends the session, and a refused action after it adds nothing", () => {
		const room = started({ seed: 4 });
		continued({ room, typed: ['0', FIRST_TAKE_TYPED] });
		continued({ room, typed: ['0', LAST_TAKE_TYPED] });
		const lines = recordOf(room);
		expect(lines.slice(-2).map((line) => line.type)).toEqual(['end', 'secret']);
		expect(lines.at(-1)).toEqual(secretLineFrom({ seed: 4, actorCount: 2 }));
		expect(continued({ room, typed: ['0', LAST_TAKE_TYPED] })).toEqual({ exitCode: 1, out: '', err: 'refused: the session is over\n' });
		expect(recordOf(room)).toEqual(lines);
	});

	it('keeps the record of the same session proceeded straight through, line for line, though each action was sent by a process of its own', async () => {
		const room = started({ seed: 4 });
		continued({ room, typed: ['0', FIRST_TAKE_TYPED] });
		continued({ room, typed: ['0', LAST_TAKE_TYPED] });
		expect(recordTextOf(room)).toBe(await proceededStraightThrough({ seed: 4, actions: [FIRST_TAKE, LAST_TAKE] }));
	});

	it("finds the room by its room id alone, whichever app's folder of the artifact directory it is in", () => {
		const artifactDirectory = newArtifactDirectory();
		run('start', OTHER_APP_ID, TAKES, TAKES, TAKES, '--artifacts', artifactDirectory);
		const room = started({ artifactDirectory });
		expect(continued({ room, typed: ['0', FIRST_TAKE_TYPED] }).out).toContain('applied: actor 0 (Actor 1) {"count":3}');
	});

	it('refuses an action for a scene that has passed, or for an agent actor, printing only the refusal, writes nothing, and exits with 1', () => {
		const room = started();
		const record = recordTextOf(room);
		expect(continued({ room, typed: ['1', FIRST_TAKE_TYPED] })).toEqual({ exitCode: 1, out: '', err: 'refused: actor 1 is an agent, which sends its own actions\n' });
		expect(continued({ room, typed: ['5', FIRST_TAKE_TYPED] })).toEqual({ exitCode: 1, out: '', err: 'refused: there is no actor 5 in a session of 2\n' });
		expect(recordTextOf(room)).toBe(record);
	});

	it('refuses an action of the wrong type, saying where and why in words, writes nothing, and exits with 1', () => {
		const room = started();
		const record = recordTextOf(room);
		const { exitCode, out, err } = continued({ room, typed: ['0', '{"count":"one"}'] });
		expect([exitCode, out, err.startsWith('refused: '), err.includes('count')]).toEqual([1, '', true, true]);
		expect(recordTextOf(room)).toBe(record);
	});

	it('says when there is no room of that room id in the artifact directory, and exits with 1', () => {
		const { artifactDirectory } = started();
		expect(run('continue', NO_ROOM_ID, '0', FIRST_TAKE_TYPED, '--artifacts', artifactDirectory)).toEqual({ exitCode: 1, out: '', err: `there is no room ${NO_ROOM_ID} in ${artifactDirectory}\n` });
	});

	it.each(NOT_ROOM_IDS)('refuses "%s", which is not a room id, before it is joined to a path, and exits with 2 and the usage', (written) => {
		const { artifactDirectory } = started();
		expect(run('continue', written, '0', FIRST_TAKE_TYPED, '--artifacts', artifactDirectory)).toEqual({ exitCode: 2, out: '', err: `${notARoomId(written)}\n${USAGE}` });
	});

	it('says, naming the file, that a room with no room.sqlite cannot be read, as a room kept before rooms were databases, and exits with 1', () => {
		const room = started();
		rmSync(join(folder, room.directory, 'room.sqlite'));
		const { exitCode, err } = continued({ room, typed: ['0', FIRST_TAKE_TYPED] });
		expect([exitCode, err]).toEqual([1, `${room.directory}/room.sqlite: cannot be read (there is none: the room was kept before rooms were databases, or was never started)\n`]);
	});

	it('exits with 2 and the usage when the action is not JSON, or not a JSON object, or the actor index not a whole number', () => {
		const room = started();
		expect(continued({ room, typed: ['0', '{count'] }).exitCode).toBe(2);
		expect(continued({ room, typed: ['0', '3'] })).toEqual({ exitCode: 2, out: '', err: `the action is a JSON object\n${USAGE}` });
		expect(continued({ room, typed: ['one', FIRST_TAKE_TYPED] })).toEqual({ exitCode: 2, out: '', err: `the actor index needs a whole number of at least 0\n${USAGE}` });
	});
});

describe('tomaton:view', () => {
	/** `tomaton:view` for a room, with what is typed after the room id. */
	const viewed = ({ room, typed }: { readonly room: StartedRoom; readonly typed: ReadonlyArray<string> }) => run('view', room.roomId, ...typed, '--artifacts', room.artifactDirectory);

	it('prints, as JSON, what the person is shown and may do now, with the session from its start, and exits with 0', () => {
		const room = started();
		continued({ room, typed: ['0', FIRST_TAKE_TYPED] });
		const { exitCode, out } = viewed({ room, typed: ['0'] });
		const live = JSON.parse(out);
		expect(exitCode).toBe(0);
		expect([live.actorIndex, live.views.length, live.scene, live.isActive, live.info.isCurrentActor, 'submittedAction' in live, live.awaitedActors, 'result' in live, 'failed' in live]).toEqual([
			0,
			3,
			3,
			true,
			true,
			false,
			[0],
			false,
			false,
		]);
	});

	it('prints what the audience is shown for `audience`', () => {
		const live = JSON.parse(viewed({ room: started(), typed: ['audience'] }).out);
		expect([live.actorIndex, live.isActive, 'info' in live]).toEqual([-1, false, false]);
	});

	it('refuses the revealed views while the session goes on, and exits with 1, and prints them for `revealed` once it is over', () => {
		const room = started({ appFolder: OWN_NUMBER });
		expect(viewed({ room, typed: ['revealed'] })).toEqual({ exitCode: 1, out: '', err: 'refused: the revealed views are shown only once the session is over\n' });
		expect(continued({ room, typed: ['0', '{"guess":1}'] }).exitCode).toBe(0);
		const live = JSON.parse(viewed({ room, typed: ['revealed'] }).out);
		expect([live.actorIndex, live.views.length, live.isActive, [...live.views[0].views[0].numbers].sort(), live.result.length]).toEqual([-2, 3, false, [1, 2], 2]);
	});

	it('refuses the revealed views of a session that is over and has none, and exits with 1', () => {
		const room = started();
		continued({ room, typed: ['0', FIRST_TAKE_TYPED] });
		continued({ room, typed: ['0', LAST_TAKE_TYPED] });
		expect(viewed({ room, typed: ['revealed'] })).toEqual({ exitCode: 1, out: '', err: 'refused: this session has no revealed views: its app gives none\n' });
	});

	it('prints what an agent actor is shown, and the action it submitted, while everyone is active and the scene waits for the person', () => {
		const live = JSON.parse(viewed({ room: started({ appFolder: EVERYONE_ACTIVE }), typed: ['1'] }).out);
		expect([live.actorIndex, live.isActive, live.submittedAction]).toEqual([1, true, take(1)]);
	});

	it('writes nothing', () => {
		const room = started();
		const record = recordTextOf(room);
		viewed({ room, typed: ['0'] });
		expect(recordTextOf(room)).toBe(record);
	});

	it('refuses an actor the session does not have, and exits with 1', () => {
		expect(viewed({ room: started(), typed: ['7'] })).toEqual({ exitCode: 1, out: '', err: 'refused: there is no actor 7 in a session of 2; the audience asks with -1\n' });
	});

	it('says when there is no room of that room id in the artifact directory, and exits with 1', () => {
		const { artifactDirectory } = started();
		expect(run('view', NO_ROOM_ID, '0', '--artifacts', artifactDirectory)).toEqual({ exitCode: 1, out: '', err: `there is no room ${NO_ROOM_ID} in ${artifactDirectory}\n` });
	});

	it.each(NOT_ROOM_IDS)('refuses "%s", which is not a room id, before it is joined to a path, and exits with 2 and the usage', (written) => {
		const { artifactDirectory } = started();
		expect(run('view', written, 'audience', '--artifacts', artifactDirectory)).toEqual({ exitCode: 2, out: '', err: `${notARoomId(written)}\n${USAGE}` });
	});

	it('exits with 2 and the usage when the actor is neither an index, `audience` nor `revealed`, or is not given', () => {
		const room = started();
		expect(viewed({ room, typed: ['someone'] })).toEqual({ exitCode: 2, out: '', err: `the actor index (or audience, or revealed) needs a whole number of at least 0\n${USAGE}` });
		expect(viewed({ room, typed: [] })).toEqual({ exitCode: 2, out: '', err: `give the room id, and the actor index, audience or revealed\n${USAGE}` });
	});
});

describe('tomaton:record', () => {
	it('prints the record so far as JSON Lines, writes nothing, and exits with 0', async () => {
		const room = started({ seed: 2 });
		const first = recorded(room);
		expect([first.exitCode, first.err, first.out]).toEqual([0, '', await proceededStraightThrough({ seed: 2, actions: [] })]);
		expect(recorded(room).out).toBe(first.out);
	});

	/** The most bytes a pipe of a shell holds. */
	const PIPE_BYTES = 65_536;

	/** Starts a session among agents alone whose record is long, and then `tomaton:record` for its room, whose output waits in a pipe to be read. */
	const pipedLongRecord = () => {
		const artifactDirectory = newArtifactDirectory();
		const { out } = run('start', LONG_RECORD, TAKES, TAKES, TAKES, '--seed', typedRootSeeds({ seed: 5, actorCount: 3 }), '--artifacts', artifactDirectory);
		const { roomId } = roomOfHeadline({ out, artifactDirectory });
		return spawn(process.execPath, [programOf('record'), roomId, '--artifacts', artifactDirectory], { env: environment(), stdio: ['ignore', 'pipe', 'pipe'] });
	};

	/** All that is written to `output`, most of it read only a while after the first of it, so that the writer has to wait. */
	const readLate = async (output: Readable): Promise<string> => {
		const chunks: Array<Buffer> = [];
		for await (const chunk of output) {
			if (chunks.length === 0) {
				await sleep(200);
			}
			chunks.push(chunk);
		}
		return Buffer.concat(chunks).toString('utf8');
	};

	it('prints the whole of a record longer than a pipe holds to a reader that starts late, and exits with 0', async () => {
		const program = pipedLongRecord();
		const closed = once(program, 'close');
		const err = text(program.stderr);
		const out = await readLate(program.stdout);
		const whole = await recordStraightThrough({ app: longRecordApp(), agentNumbers: [0, 0, 0], seed: 5, actions: [] });
		expect(whole.length).toBeGreaterThan(10 * PIPE_BYTES);
		// Compared as a whole, not with `toBe`, which would print both records.
		expect([out.length, out === whole]).toEqual([whole.length, true]);
		expect([(await closed)[0], await err]).toEqual([0, '']);
	});

	it('ends quietly, with 0, when its reader closes after the first bytes', async () => {
		const program = pipedLongRecord();
		const closed = once(program, 'close');
		const err = text(program.stderr);
		await once(program.stdout, 'data');
		program.stdout.destroy();
		expect([(await closed)[0], await err]).toEqual([0, '']);
	});

	it('says when there is no room of that room id, and exits with 1', () => {
		const { artifactDirectory } = started();
		expect(run('record', NO_ROOM_ID, '--artifacts', artifactDirectory)).toEqual({ exitCode: 1, out: '', err: `there is no room ${NO_ROOM_ID} in ${artifactDirectory}\n` });
	});

	it('exits with 2 and the usage when no room id is given, or what is given is not one', () => {
		expect(run('record')).toEqual({ exitCode: 2, out: '', err: `give the room id\n${USAGE}` });
		expect(run('record', '1')).toEqual({ exitCode: 2, out: '', err: `${notARoomId('1')}\n${USAGE}` });
	});
});
