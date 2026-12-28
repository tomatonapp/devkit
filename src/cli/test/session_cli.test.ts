/**
 * The command line that keeps a room's session as an artifact: the programs
 * `tomaton:start`, `tomaton:continue`, `tomaton:view` and `tomaton:record`.
 *
 * It ends the process with an exit code, so it is tested as it is used: run
 * as a program, on files written for the test. Each action is sent by a
 * process of its own, so the session is opened from its artifact every time.
 * The tomaton is Pick Up, in a JSON directory `pick-up/schema`, so its
 * app id is `pick-up`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type TomatonAction, type SessionRecord, type ActorAction, readTomaton, readAgent, rootSeedsOf, type Seeds, secretLineOf, seedsOf, toJsonLines } from '@tomatonapp/tomaton-v1';
import { agentActor } from '@tomatonapp/session-service';
import { Effect } from 'effect';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { letAnyoneSend, pickUp, proceededInMemory, take, taker } from '@tomatonapp/tomaton-v1/test';
import { openArtifactSession } from '../../artifacts/artifacts.ts';
import type { SessionCommand } from '../session_cli.ts';

const USAGE = [
	'usage: npm run tomaton:start -- <json dir> <actor>... [--seed <root seeds>] [--artifacts <dir>]',
	'       npm run tomaton:continue -- <room id> <actor index> <action as JSON> [--artifacts <dir>]',
	'       npm run tomaton:view -- <room id> <actor index | audience> [--artifacts <dir>]',
	'       npm run tomaton:record -- <room id> [--artifacts <dir>]',
	'',
].join('\n');

/** The JSON directory of the tests, an app's `schema/` folder, and the app id it gives: the name of the folder it is in. */
const SCHEMA = 'pick-up/schema';
const APP_ID = 'pick-up';
/** The same tomaton in a JSON directory that is not named `schema`, whose own name is its app id. */
const PLAIN_SCHEMA = 'plain-pick-up';
/** Pick Up with everyone active at once, beside the agent: an agent then submits while the scene waits for a person. */
const EVERYONE_ACTIVE_SCHEMA = 'everyone-active/schema';
/** What a room id is written as, to find one in what the command prints. */
const ROOM_ID = '[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
/** A room id no test opens. */
const NO_ROOM_ID = '017f22e2-79b0-7cc3-98c4-dc0c0c07398f';
/** The words of a room id that is not one, refused before it is joined to a path. */
const notARoomId = (written: string): string => `"${written}" is not a room id: a room id is a UUID version 7, given in full and in lowercase, such as 017f22e2-79b0-7cc3-98c4-dc0c0c07398f`;

/** The agent's id in the JSON directory of the tests: its file is `agents/takes.json`. */
const TAKES = 'takes';
/** An agent that fails once it is to take from a deck that cards were taken from: its file is `agents/broken.json`. */
const BROKEN = 'broken';
/** An agent that is not valid for the tomaton: its file is `agents/invalid.json`. */
const INVALID = 'invalid';
/** An agent whose action is outside the limits of the tomaton's action type, its count 9: its file is `agents/out-of-range.json`. */
const OUT_OF_RANGE = 'out-of-range';
/** The agent again under three other ids, each in a file of its own (`agents/first.json`, and so on), each marked by the count of questions `asked` its own context starts with: agents to tell apart in the order they are given. */
const [FIRST, SECOND, THIRD] = ['first', 'second', 'third'];
/** A JSON directory whose tomaton is not valid, beside the agent: `invalid-schema/tomaton.json`. */
const INVALID_SCHEMA = 'invalid-schema';

let folder: string;

/** Writes `value` as the JSON file `file` of the test's folder, after `change`, making its directory when it is missing. */
const writeJsonFile = ({ file, value, change = () => {} }: { readonly file: string; readonly value: unknown; readonly change?: (draft: any) => void }) => {
	const draft: any = structuredClone(value);
	change(draft);
	mkdirSync(dirname(join(folder, file)), { recursive: true });
	writeFileSync(join(folder, file), JSON.stringify(draft));
};

beforeAll(() => {
	folder = mkdtempSync(join(tmpdir(), 'tomaton-artifacts-'));
	writeJsonFile({ file: `${SCHEMA}/tomaton.json`, value: pickUp() });
	writeJsonFile({ file: `${SCHEMA}/agents/${TAKES}.json`, value: taker() });
	writeJsonFile({
		file: `${SCHEMA}/agents/${BROKEN}.json`,
		value: taker(),
		change: (agent) => (agent.mainFunction.states.take.assigns[0].value = 'info.deckSize < 6 ? context.counts[9] : context.counts[0]'),
	});
	writeJsonFile({ file: `${SCHEMA}/agents/${INVALID}.json`, value: taker(), change: (agent) => (agent.mainFunction.states.done.action = "'nobody'") });
	writeJsonFile({ file: `${SCHEMA}/agents/${OUT_OF_RANGE}.json`, value: taker(), change: (agent) => agent.mainFunction.states.done.assigns.push({ path: 'context.action.count', value: '9' }) });
	for (const [id, mark] of [
		[FIRST, 0],
		[SECOND, 1],
		[THIRD, 2],
	] as const) {
		writeJsonFile({ file: `${SCHEMA}/agents/${id}.json`, value: taker(), change: (agent) => (agent.mainFunction.initialContext.asked = mark) });
	}
	writeJsonFile({ file: `${PLAIN_SCHEMA}/tomaton.json`, value: pickUp() });
	writeJsonFile({ file: `${PLAIN_SCHEMA}/agents/${TAKES}.json`, value: taker() });
	writeJsonFile({ file: `${EVERYONE_ACTIVE_SCHEMA}/tomaton.json`, value: pickUp(), change: letAnyoneSend });
	writeJsonFile({ file: `${EVERYONE_ACTIVE_SCHEMA}/agents/${TAKES}.json`, value: taker() });
	writeJsonFile({ file: `${INVALID_SCHEMA}/tomaton.json`, value: pickUp(), change: (tomaton) => (tomaton.mainFunction.result = "'nobody'") });
	writeJsonFile({ file: `${INVALID_SCHEMA}/agents/${TAKES}.json`, value: taker() });
});
afterAll(() => {
	rmSync(folder, { recursive: true, force: true });
});

/** Runs the program of `command` with what was typed after it, as if typed in the test's folder. */
const run = (command: SessionCommand, ...typed: ReadonlyArray<string>) => {
	const program = fileURLToPath(new URL(`../session_${command}.ts`, import.meta.url));
	// `npm run` sets INIT_CWD to where the command was typed; the paths given are meant from there.
	const result = spawnSync(process.execPath, [program, ...typed], { encoding: 'utf8', env: { ...process.env, INIT_CWD: folder, NODE_NO_WARNINGS: '1' } });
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
const typedRootSeeds = ({ seed, actorCount }: { readonly seed: number; readonly actorCount: number }): string => rootSeedsOf(seedsOf({ seed, actorCount })).join(',');

/** Starts a session of Pick Up, or of the tomaton of `schema`, with a person as actor 0 and the agent as actor 1, from the root seeds of `seed`, in `artifactDirectory` (one of its own unless given), and gives the room. */
const started = ({ seed = 1, artifactDirectory = newArtifactDirectory(), schema = SCHEMA }: { readonly seed?: number; readonly artifactDirectory?: string; readonly schema?: string } = {}): StartedRoom => {
	const { exitCode, out } = run('start', schema, 'person', TAKES, '--seed', typedRootSeeds({ seed, actorCount: 2 }), '--artifacts', artifactDirectory);
	expect(exitCode).toBe(0);
	return roomOfHeadline({ out, artifactDirectory });
};
/** Sends one action of the person in a room: `tomaton:continue` with what is typed after the room id. */
const continued = ({ room, typed }: { readonly room: StartedRoom; readonly typed: ReadonlyArray<string> }) => run('continue', room.roomId, ...typed, '--artifacts', room.artifactDirectory);
const fileIn = ({ room, file }: { readonly room: StartedRoom; readonly file: string }): string => readFileSync(join(folder, room.directory, file), 'utf8');

/** The person's first take, which leaves the agent three cards to take, and their last, which takes the two the agent leaves and ends the session. */
const FIRST_TAKE: TomatonAction = take(1);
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

/** The id of the agent of each agent actor of a room, by actor index, told apart in the JSON its database keeps by the mark each of the three has in its initial context. */
const agentIdsOf = (room: StartedRoom): ReadonlyArray<readonly [number, string]> =>
	Effect.runSync(openArtifactSession({ artifact: { appId: APP_ID, roomId: room.roomId, directory: join(folder, room.directory) } }))
		.database.select({ actorIndex: agentActor.actorIndex, agent: agentActor.agent })
		.from(agentActor)
		.all()
		.map(({ actorIndex, agent }) => [actorIndex, [FIRST, SECOND, THIRD][(agent as any).mainFunction.initialContext.asked] ?? ''] as const)
		.sort(([first], [second]) => first - second);

/** The record, as JSON Lines, of the same session proceeded straight through with `@tomatonapp/tomaton-v1`: the person sends `actions`, one after another. When they end the session, the record ends with the `secret` line, as whoever keeps a session adds it. */
const proceededStraightThrough = ({ seed, actions }: { readonly seed: number; readonly actions: ReadonlyArray<TomatonAction> }): string =>
	Effect.runSync(
		Effect.gen(function* () {
			const tomaton = yield* readTomaton(pickUp());
			const agent = yield* readAgent({ tomaton, input: taker() });
			const seeds = seedsOf({ seed, actorCount: 2 });
			const personActions = actions.map((action): ActorAction => ({ actorIndex: 0, action }));
			const { sequencer, recorder } = proceededInMemory({ tomaton, agents: [undefined, agent], seeds, personActions });
			return toJsonLines([...recorder.record, ...(sequencer.isOver ? [secretLineOf(seeds)] : [])]);
		}).pipe(Effect.orDie),
	);

describe('tomaton:start', () => {
	it('starts the session, has the agents send until it waits for the person, says so with the root seeds given, the room id and the directory it is kept in, and exits with 0', () => {
		const artifactDirectory = newArtifactDirectory();
		const { exitCode, out } = run('start', SCHEMA, TAKES, 'person', '--seed', typedRootSeeds({ seed: 1, actorCount: 2 }), '--artifacts', artifactDirectory);
		expect(exitCode).toBe(0);
		const lines = out.trimEnd().split('\n');
		expect(lines[0]).toMatch(new RegExp(`^${APP_ID}: Agent 1, Actor 2, root seeds given, room (${ROOM_ID}), kept in ${artifactDirectory}/${APP_ID}/\\1$`));
		expect(lines).toContain('applied: actor 0 (Agent 1) {"count":3}');
		expect(lines).toContain('scene 2');
		expect(lines).toContain('waiting for actor 1 (Actor 2)');
		expect(lines.some((line) => line.startsWith('  info: {"isCurrentActor":true,"deckSize":3,'))).toBe(true);
	});

	it('keeps the session as an artifact: artifact.json, the JSON directory as an absolute path and each actor as typed, and room.sqlite, which holds the record of the same session proceeded straight through', () => {
		const room = started({ seed: 3 });
		expect(readdirSync(join(folder, room.directory)).sort()).toEqual(['artifact.json', 'room.sqlite']);
		expect(JSON.parse(fileIn({ room, file: 'artifact.json' }))).toEqual({ jsonDirectory: join(folder, SCHEMA), actors: [{ type: 'person' }, { type: 'agent', id: TAKES }] });
		expect(recordTextOf(room)).toBe(proceededStraightThrough({ seed: 3, actions: [] }));
	});

	it('draws the root seeds at random when none are typed, so every seed is drawn on its own, and says so', () => {
		const artifactDirectory = newArtifactDirectory();
		const { exitCode, out } = run('start', SCHEMA, TAKES, TAKES, TAKES, '--artifacts', artifactDirectory);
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

	it('keeps a tomaton read from a JSON directory not named schema in a folder named for that directory, beside the folders of other apps', () => {
		const artifactDirectory = newArtifactDirectory();
		started({ artifactDirectory });
		const { exitCode, out } = run('start', PLAIN_SCHEMA, TAKES, TAKES, TAKES, '--artifacts', artifactDirectory);
		expect(exitCode).toBe(0);
		expect(roomOfHeadline({ out, artifactDirectory }).directory).toMatch(new RegExp(`^${artifactDirectory}/${PLAIN_SCHEMA}/${ROOM_ID}$`));
		expect(readdirSync(join(folder, artifactDirectory)).sort()).toEqual([APP_ID, PLAIN_SCHEMA].sort());
	});

	it('gives the same agent to several actors, and the same session for the same root seeds', () => {
		const [first, again] = [started({ seed: 4 }), started({ seed: 4 })];
		expect(recordTextOf(again)).toBe(recordTextOf(first));
	});

	it('proceeds the whole session when every actor is an agent, says what the tomaton applied and how it ended, and exits with 0', () => {
		const artifactDirectory = newArtifactDirectory();
		const { exitCode, out, err } = run('start', SCHEMA, TAKES, TAKES, TAKES, TAKES, '--artifacts', artifactDirectory);
		expect([exitCode, err]).toEqual([0, '']);
		const lines = out.trimEnd().split('\n');
		expect(lines[0]).toMatch(new RegExp(`^${APP_ID}: Agent 1, Agent 2, Agent 3, Agent 4, root seeds drawn at random, room ${ROOM_ID}, kept in `));
		// The first two take three cards each, which leaves the deck empty and ends the session.
		expect(lines.filter((line) => line.startsWith('applied: '))).toEqual(['applied: actor 0 (Agent 1) {"count":3}', 'applied: actor 1 (Agent 2) {"count":3}']);
		expect(lines.at(-1)).toMatch(/^session over after 2 scenes: result \d+ \d+ 0 0$/);
		expect(lineTypesIn(roomOfHeadline({ out, artifactDirectory })).slice(-2)).toEqual(['end', 'secret']);
	});

	it('gives each actor the agent of its own id, in the order the ids are given', () => {
		const artifactDirectory = newArtifactDirectory();
		const { exitCode, out } = run('start', SCHEMA, FIRST, SECOND, FIRST, THIRD, '--artifacts', artifactDirectory);
		expect(exitCode).toBe(0);
		expect(agentIdsOf(roomOfHeadline({ out, artifactDirectory }))).toEqual([
			[0, FIRST],
			[1, SECOND],
			[2, FIRST],
			[3, THIRD],
		]);
	});

	it('starts the record with the views of the start and, when the agents take it to its end, ends it with its seeds right after the end', () => {
		const artifactDirectory = newArtifactDirectory();
		const room = roomOfHeadline({ out: run('start', SCHEMA, FIRST, SECOND, FIRST, '--seed', typedRootSeeds({ seed: 7, actorCount: 3 }), '--artifacts', artifactDirectory).out, artifactDirectory });
		const lines = recordOf(room);
		expect(lines[0]?.type).toBe('start');
		expect(lines.at(-2)).toEqual({ type: 'end', scenes: 2, result: expect.any(Array) });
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
			run('start', SCHEMA, ...Array.from({ length: 4 }, () => TAKES), '--seed', typedRootSeeds({ seed, actorCount: 4 }), '--artifacts', newArtifactDirectory()).out.split('\n').slice(1).join('\n');
		const [first, again, other] = [proceededWith(7), proceededWith(7), proceededWith(8)];
		expect(again).toBe(first);
		expect(other).not.toBe(first);
	});

	it('takes the options before the JSON directory and the actors as well as after', () => {
		const artifactDirectory = newArtifactDirectory();
		expect(run('start', '--seed', typedRootSeeds({ seed: 7, actorCount: 3 }), '--artifacts', artifactDirectory, SCHEMA, TAKES, TAKES, TAKES).out.split('\n')[0]).toMatch(
			new RegExp(`^${APP_ID}: Agent 1, Agent 2, Agent 3, root seeds given, room ${ROOM_ID}, kept in ${artifactDirectory}/`),
		);
	});

	it('cuts the seeds from the root seeds typed, four for each seed, in order, spaces around the commas or not', () => {
		const rootSeeds = Array.from({ length: 20 }, (_, place) => 4_000_000_000 + place);
		const artifactDirectory = newArtifactDirectory();
		const room = roomOfHeadline({ out: run('start', SCHEMA, TAKES, TAKES, TAKES, '--seed', rootSeeds.join(' , '), '--artifacts', artifactDirectory).out, artifactDirectory });
		const seeds = seedsOfEnded(room);
		expect(seeds === undefined ? [] : rootSeedsOf(seeds)).toEqual(rootSeeds);
	});

	it('refuses root seeds that are not four for each seed of the session, says how many it takes, exits with 1, and writes nothing', () => {
		const artifactDirectory = newArtifactDirectory();
		for (const typed of ['1', typedRootSeeds({ seed: 1, actorCount: 3 }), `${typedRootSeeds({ seed: 1, actorCount: 2 })},5`]) {
			const { exitCode, out, err } = run('start', SCHEMA, 'person', TAKES, '--seed', typed, '--artifacts', artifactDirectory);
			expect([exitCode, out]).toEqual([1, '']);
			expect(err).toMatch(/^refused: a session of 2 actors has 4 seeds of 4 numbers, so 16 root seeds, and (1 was|20 were|17 were) given\n$/);
		}
		expect(existsSync(join(folder, artifactDirectory))).toBe(false);
	});

	it("says which agent failed when one gives an action that does not fit the tomaton's, and exits with 1: a session among agents is never left waiting with nobody to send", () => {
		const artifactDirectory = newArtifactDirectory();
		const { exitCode, out, err } = run('start', SCHEMA, OUT_OF_RANGE, OUT_OF_RANGE, OUT_OF_RANGE, '--artifacts', artifactDirectory);
		expect([exitCode, err]).toEqual([1, 'the agent of actor 0 failed at mainFunction.states.done.action.count: does not fit the tomaton\'s "actionSchema": Expected a value less than or equal to 3\n']);
		expect(out.trimEnd().split('\n').slice(1)).toEqual(['session failed in scene 1: over, with no result']);
		expect(lineTypesIn(roomOfHeadline({ out, artifactDirectory }))).toEqual(['start', 'failed', 'secret']);
	});

	it('keeps no room when the tomaton does not take that many actors, and exits with 1', () => {
		const artifactDirectory = newArtifactDirectory();
		const { exitCode, err } = run('start', SCHEMA, 'person', '--artifacts', artifactDirectory);
		expect([exitCode, err]).toEqual([1, 'refused: this tomaton takes 2 to 4 actors, not 1\n']);
		expect(readdirSync(join(folder, artifactDirectory, APP_ID))).toEqual([]);
	});

	it('keeps no room when an agent is not valid, says which file and why, and exits with 1', () => {
		const artifactDirectory = newArtifactDirectory();
		expect(run('start', SCHEMA, TAKES, INVALID, TAKES, '--artifacts', artifactDirectory)).toEqual({
			exitCode: 1,
			out: '',
			err: `${SCHEMA}/agents/invalid.json: the agent is invalid\n  mainFunction.states.done.action: must produce Pick, but produces string\n`,
		});
		expect(readdirSync(join(folder, artifactDirectory, APP_ID))).toEqual([]);
	});

	it('keeps no room when the tomaton is not valid, says why, with where, and exits with 1', () => {
		const artifactDirectory = newArtifactDirectory();
		expect(run('start', INVALID_SCHEMA, TAKES, TAKES, TAKES, '--artifacts', artifactDirectory)).toEqual({
			exitCode: 1,
			out: '',
			err: 'the tomaton is invalid\n  mainFunction.result: must produce list<int>, but produces string\n',
		});
		expect(readdirSync(join(folder, artifactDirectory, INVALID_SCHEMA))).toEqual([]);
	});

	it('writes nothing when the JSON directory holds no tomaton it can read, says which file, and exits with 1', () => {
		const artifactDirectory = newArtifactDirectory();
		const { exitCode, out, err } = run('start', 'nowhere', TAKES, TAKES, TAKES, '--artifacts', artifactDirectory);
		expect([exitCode, out]).toEqual([1, '']);
		expect(err).toMatch(/^nowhere\/tomaton\.json: cannot be read \(.*no such file.*\)\n$/i);
		expect(existsSync(join(folder, artifactDirectory))).toBe(false);
	});

	it('says which agent file cannot be read, and exits with 1', () => {
		const { exitCode, err } = run('start', SCHEMA, TAKES, 'nobody', TAKES, '--artifacts', newArtifactDirectory());
		expect(exitCode).toBe(1);
		expect(err.startsWith(`${SCHEMA}/agents/nobody.json: cannot be read `)).toBe(true);
	});

	it('keeps the room all the same when the agents fail, with what was applied before and the failure that ended the session, says that it failed, then why, and exits with 1', () => {
		const artifactDirectory = newArtifactDirectory();
		const { exitCode, out, err } = run('start', SCHEMA, BROKEN, BROKEN, BROKEN, '--artifacts', artifactDirectory);
		expect(exitCode).toBe(1);
		expect(err).toMatch(/^the agent of actor 1 failed at mainFunction\.states\.take\.assigns\.0\.value: /);
		// The first agent takes from the whole deck, and the second fails once it is to take from what is left.
		expect(out.split('\n').filter((line) => line.startsWith('applied: '))).toHaveLength(1);
		expect(out.trimEnd().split('\n').at(-1)).toBe('session failed in scene 2: over, with no result');
		expect(lineTypesIn(roomOfHeadline({ out, artifactDirectory }))).toEqual(['start', 'scene', 'failed', 'secret']);
	});

	it.each<readonly [string, ReadonlyArray<string>, string]>([
		['no actor is given', [SCHEMA], 'give the JSON directory, then `person` or the id of an agent for each actor'],
		['an agent id has a path', [SCHEMA, '../takes', TAKES, TAKES], '"../takes" is not the id of an agent: an id is the name of its file in agents, with no path and without .json'],
		['an agent id is ..', [SCHEMA, '..', TAKES, TAKES], '".." is not the id of an agent: an id is the name of its file in agents, with no path and without .json'],
		['an option is not known', [SCHEMA, TAKES, '--fast'], 'there is no option --fast'],
		['`--seed` has no root seeds', [SCHEMA, TAKES, '--seed'], ROOT_SEEDS_NEEDED],
		['`--seed` has a root seed that is not a whole number', [SCHEMA, TAKES, '--seed', '1,x,3'], ROOT_SEEDS_NEEDED],
		['`--seed` has an empty root seed', [SCHEMA, TAKES, '--seed', '1,,3'], ROOT_SEEDS_NEEDED],
		['`--seed` has a root seed of more than 32 bits', [SCHEMA, TAKES, '--seed', '1,4294967296'], ROOT_SEEDS_NEEDED],
		['`--seed` has a negative root seed', [SCHEMA, TAKES, '--seed', '-1'], ROOT_SEEDS_NEEDED],
		['`--artifacts` has no directory', [SCHEMA, TAKES, '--artifacts'], '--artifacts needs the name of a directory'],
	])('says how to use it when %s, and exits with 2', (_label, typed, reason) => {
		expect(run('start', ...typed)).toEqual({ exitCode: 2, out: '', err: `${reason}\n${USAGE}` });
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
		expect(lines.filter((line) => line.startsWith('applied: '))).toEqual(['applied: actor 0 (Actor 1) {"count":1}', 'applied: actor 1 (Agent 2) {"count":3}']);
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
		expect(lines.at(-1)).toEqual(secretLineOf(seedsOf({ seed: 4, actorCount: 2 })));
		expect(continued({ room, typed: ['0', LAST_TAKE_TYPED] })).toEqual({ exitCode: 1, out: '', err: 'refused: the session is over\n' });
		expect(recordOf(room)).toEqual(lines);
	});

	it('keeps the record of the same session proceeded straight through, line for line, though each action was sent by a process of its own', () => {
		const room = started({ seed: 4 });
		continued({ room, typed: ['0', FIRST_TAKE_TYPED] });
		continued({ room, typed: ['0', LAST_TAKE_TYPED] });
		expect(recordTextOf(room)).toBe(proceededStraightThrough({ seed: 4, actions: [FIRST_TAKE, LAST_TAKE] }));
	});

	it("finds the room by its room id alone, whichever app's folder of the artifact directory it is in", () => {
		const artifactDirectory = newArtifactDirectory();
		run('start', PLAIN_SCHEMA, TAKES, TAKES, TAKES, '--artifacts', artifactDirectory);
		const room = started({ artifactDirectory });
		expect(continued({ room, typed: ['0', FIRST_TAKE_TYPED] }).out).toContain('applied: actor 0 (Actor 1) {"count":1}');
	});

	it('refuses an action for a scene that has passed, or for an agent actor, printing only the refusal, writes nothing, and exits with 1', () => {
		const room = started();
		const record = recordTextOf(room);
		expect(continued({ room, typed: ['1', FIRST_TAKE_TYPED] })).toEqual({ exitCode: 1, out: '', err: 'refused: actor 1 is an agent, which sends its own actions\n' });
		expect(continued({ room, typed: ['5', FIRST_TAKE_TYPED] })).toEqual({ exitCode: 1, out: '', err: 'refused: there is no actor 5 in a session of 2\n' });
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

	it('prints what an agent actor is shown, and the action it submitted, while everyone is active and the scene waits for the person', () => {
		const live = JSON.parse(viewed({ room: started({ schema: EVERYONE_ACTIVE_SCHEMA }), typed: ['1'] }).out);
		expect([live.actorIndex, live.isActive, live.submittedAction]).toEqual([1, true, take(3)]);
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

	it('exits with 2 and the usage when the actor is neither an index nor `audience`, or is not given', () => {
		const room = started();
		expect(viewed({ room, typed: ['someone'] })).toEqual({ exitCode: 2, out: '', err: `the actor index (or audience) needs a whole number of at least 0\n${USAGE}` });
		expect(viewed({ room, typed: [] })).toEqual({ exitCode: 2, out: '', err: `give the room id, and the actor index or audience\n${USAGE}` });
	});
});

describe('tomaton:record', () => {
	it('prints the record so far as JSON Lines, writes nothing, and exits with 0', () => {
		const room = started({ seed: 2 });
		const first = recorded(room);
		expect([first.exitCode, first.err, first.out]).toEqual([0, '', proceededStraightThrough({ seed: 2, actions: [] })]);
		expect(recorded(room).out).toBe(first.out);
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
