/** What of an app a session is opened with: read from its folder, and validated each time. */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { allAtOnce, bytesOf, jsonBytesOf, MANIFEST, pickUp, type TestApp, wholeAppOf } from '@tomatonapp/tomaton-app/test';
import { Effect } from 'effect';
import { afterAll, describe, expect, it } from 'vitest';
import { lanes, lanesManifest } from '../../test/async_apps.ts';
import { writeApp } from '../../test/test_app.ts';
import { ActorCountRefused, type AskedAgent, checkSessionSeconds, ConfigRefused, isAgentNumberWritten, NoSuchAgent, readAppManifest, readSessionFiles, SessionSecondsRefused } from '../session_files.ts';

const folder = mkdtempSync(join(tmpdir(), 'tomaton-session-files-'));
afterAll(() => {
	rmSync(folder, { recursive: true, force: true });
});

let appDirectories = 0;
/** Writes the manifest and the `schema/` of `app`, Pick Up unless given another, with `changes` made to its files, into a folder of its own, and gives the folder. */
const written = (changes: Readonly<Record<string, Uint8Array | undefined>> = {}, app: TestApp = pickUp()): string => {
	const directory = join(folder, `app-${++appDirectories}`);
	mkdirSync(directory);
	const rules = [...wholeAppOf(app)].filter(([file]) => file === 'manifest.json' || file.startsWith('schema/'));
	writeApp({ directory, files: new Map(Object.entries({ ...Object.fromEntries(rules), ...changes }).flatMap(([file, bytes]) => (bytes === undefined ? [] : [[file, bytes] as const]))) });
	return directory;
};

/** What reading the app in `appDirectory` fails with. */
const failureOf = ({ appDirectory, config, agents = [undefined, { id: '0' }] }: { readonly appDirectory: string; readonly config?: unknown; readonly agents?: ReadonlyArray<AskedAgent | undefined> }) =>
	Effect.runSync(Effect.flip(readSessionFiles({ appDirectory, config, agents })));

describe('readSessionFiles', () => {
	it("gives the JSON of the app's rules, and of each actor's agent by its number, none for a person, from an app with no more than its manifest and its schema/", () => {
		const { main, init, initialContext, defaultConfig, agents } = JSON.parse(JSON.stringify(pickUp()));
		const files = (agentNumber: number) => {
			const { agent, init, initialContext, defaultConfig: config } = agents[agentNumber];
			return { agent, init, initialContext, config };
		};
		expect(Effect.runSync(readSessionFiles({ appDirectory: written(), agents: [{ id: '1' }, undefined, { id: '0' }] }))).toEqual({ app: { main, init, initialContext }, config: defaultConfig, agents: [files(1), undefined, files(0)] });
	});

	it('reads nothing else of the app: neither a frontend that would be refused nor a file the format has no name for', () => {
		const appDirectory = written({ 'frontend/script.js': new Uint8Array(), 'src/notes.txt': bytesOf('notes') });
		expect(Effect.runSync(readSessionFiles({ appDirectory, agents: [undefined, undefined] })).agents).toEqual([undefined, undefined]);
	});

	it.each<readonly [string, Readonly<Record<string, Uint8Array | undefined>>, string]>([
		['no manifest', { 'manifest.json': undefined }, 'manifest.json'],
		['no init.json', { 'schema/init.json': undefined }, 'schema/init.json'],
		['an agent that is no agent', { 'schema/agents/1/agent.json': bytesOf('{}') }, 'schema/agents/1/agent.json'],
		['fewer agents than its manifest says', { 'manifest.json': jsonBytesOf({ ...MANIFEST, agentCount: 3 }) }, 'schema/agents/2/agent.json'],
	])('fails for an app with %s, naming the file', (_label, changes, file) => {
		expect(failureOf({ appDirectory: written(changes) })).toMatchObject({ _tag: 'InvalidApp', file });
	});

	it('fails for a folder that is not there', () => {
		const appDirectory = join(folder, 'nowhere');
		expect(failureOf({ appDirectory })).toMatchObject({ _tag: 'UnreadableDirectory', path: appDirectory });
	});

	it('refuses fewer and more actors than the manifest says the app takes, and takes the fewest and the most', () => {
		const appDirectory = written();
		const persons = (actorCount: number) => Array.from({ length: actorCount }, () => undefined);
		expect([1, 5].map((actorCount) => failureOf({ appDirectory, agents: persons(actorCount) }))).toEqual([1, 5].map((actorCount) => new ActorCountRefused({ actorCount, fewest: 2, most: 4 })));
		expect([2, 4].map((actorCount) => Effect.runSync(readSessionFiles({ appDirectory, agents: persons(actorCount) })).agents.length)).toEqual([2, 4]);
	});

	it.each(['2', '-1', '../0', 'takes'])('refuses the agent %s, which the app does not have', (id) => {
		expect(failureOf({ appDirectory: written(), agents: [undefined, { id }] })).toEqual(new NoSuchAgent({ id, agentCount: 2 }));
	});

	describe('of an app with something to choose', () => {
		const appDirectory = written({}, allAtOnce());

		it('gives the defaults of the app and of each agent where nothing was chosen', () => {
			const { config, agents } = Effect.runSync(readSessionFiles({ appDirectory, agents: [undefined, { id: '0' }] }));
			expect([config, agents.map((agent) => agent?.config)]).toEqual([{ sceneCount: 3, startingScore: 'zero', isAnyNumberAdded: false }, [undefined, { greatestNumber: 5 }]]);
		});

		it('gives what was chosen, and two actors of one agent each their own', () => {
			const chosen = { sceneCount: 1, startingScore: 'own-index', isAnyNumberAdded: true };
			const { config, agents } = Effect.runSync(readSessionFiles({ appDirectory, config: chosen, agents: [{ id: '0', config: { greatestNumber: 1 } }, { id: '0', config: { greatestNumber: 2 } }] }));
			expect([config, agents.map((agent) => agent?.config)]).toEqual([chosen, [{ greatestNumber: 1 }, { greatestNumber: 2 }]]);
		});

		it("refuses a config that does not fit, saying whose it is and which field, and null, which is no way to leave one out", () => {
			const config = { sceneCount: 9, startingScore: 'zero', isAnyNumberAdded: false };
			expect(failureOf({ appDirectory, config })).toEqual(new ConfigRefused({ mistakes: [{ path: 'sceneCount', message: 'must be a whole number from 1 to 5' }] }));
			expect(failureOf({ appDirectory, agents: [undefined, { id: '0', config: {} }] })).toMatchObject({ _tag: 'ConfigRefused', actorIndex: 1, mistakes: [{ path: 'greatestNumber' }] });
			expect(failureOf({ appDirectory, config: null })).toMatchObject({ _tag: 'ConfigRefused', mistakes: [{ path: '' }] });
		});
	});
});

describe('readAppManifest', () => {
	it('gives the manifest, which says the type of the app, whatever its schema/ holds', () => {
		const appDirectory = written({ 'schema/main.json': undefined });
		expect(Effect.runSync(readAppManifest(appDirectory))).toMatchObject({ type: 'sync', actors: { min: 2, max: 4 } });
	});

	it('fails for an app without one, and for a folder that is not there', () => {
		expect(Effect.runSync(Effect.flip(readAppManifest(written({ 'manifest.json': undefined }))))).toMatchObject({ _tag: 'InvalidApp', file: 'manifest.json' });
		expect(Effect.runSync(Effect.flip(readAppManifest(join(folder, 'nowhere'))))).toMatchObject({ _tag: 'UnreadableDirectory' });
	});
});

describe('checkSessionSeconds', () => {
	const manifest = lanesManifest(lanes());

	it("takes a whole number of seconds from the manifest's shortest to its longest, and no other", () => {
		expect([10, 15, 20].map((sessionSeconds) => Effect.runSync(checkSessionSeconds({ sessionSeconds, manifest })))).toEqual([undefined, undefined, undefined]);
		expect([9, 21, 10.5, Number.NaN].map((sessionSeconds) => Effect.runSync(Effect.flip(checkSessionSeconds({ sessionSeconds, manifest }))))).toEqual(
			[9, 21, 10.5, Number.NaN].map((sessionSeconds) => new SessionSecondsRefused({ sessionSeconds, shortest: 10, longest: 20 })),
		);
	});
});

describe('isAgentNumberWritten', () => {
	it('takes a whole number from 0, in digits', () => {
		expect(['0', '12', '01', '-1', '1.0', '', 'one'].map(isAgentNumberWritten)).toEqual([true, true, false, false, false, false, false]);
	});
});
