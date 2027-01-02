/** The app the devkit serves, read and checked, and what the pages take of it. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { allAtOnce, wholeAppOf } from '@tomatonapp/tomaton-app/test';
import { Effect } from 'effect';
import { afterAll, describe, expect, it } from 'vitest';
import { frontendOf, agentIconOf, agentsOf, choosableConfigOfAgent, choosableConfigOfApp, configNamesOf, readServedApp, roomAppOf, titleOf } from '../served_app.ts';
import { ECHOING_FRONTEND, writePickUp, writeWholeApp } from '../../test/test_app.ts';

const pickUpApp = writePickUp('served-app');
afterAll(pickUpApp.remove);

describe('readServedApp', () => {
	const served = Effect.runSync(readServedApp(pickUpApp.appDirectory));
	const { files } = served;

	it("gives the app's title and its agents, by number, in the default locale directory", () => {
		expect(titleOf(served)).toBe('Pick Up');
		expect(agentsOf(served)).toEqual([
			{ id: '0', name: 'Takes one' },
			{ id: '1', name: 'Fails' },
		]);
	});

	it('gives the room page the map of locales and what each directory says, its description included', () => {
		const app = roomAppOf(served);
		expect(app.localeDirectories).toEqual({ 'en-US': 'en', 'en-GB': 'en', 'ja-JP': 'ja' });
		expect(app.defaultLocaleDirectory).toBe('en');
		expect(Object.keys(app.directories)).toEqual(['en', 'ja']);
		expect(app.directories.ja?.displayStrings.app).toBe('ピックアップ');
		expect(app.directories.en?.description.startsWith('#')).toBe(true);
	});

	it("gives an agent's icon as a data: URL, and nothing for an agent the app has none of", () => {
		expect(agentIconOf({ files, agentNumber: 1 })?.startsWith('data:image/png;base64,iVBORw0KGgo')).toBe(true);
		expect(agentIconOf({ files, agentNumber: 7 })).toBeUndefined();
	});

	it("gives the frontend's script and styles", () => {
		expect(frontendOf(files)).toEqual({ script: ECHOING_FRONTEND, styles: 'body { margin: 0; }\n' });
	});

	it('gives what may be chosen for the app and for an agent, with the defaults, and the names of each in every locale directory', () => {
		const chosenApp = writeWholeApp({ name: 'served-app-config', files: wholeAppOf(allAtOnce()) });
		const chosen = Effect.runSync(readServedApp(chosenApp.appDirectory));
		chosenApp.remove();
		expect(choosableConfigOfApp(chosen)).toEqual({
			fields: [
				{ name: 'sceneCount', kind: 'integer', minimum: 1, maximum: 5 },
				{ name: 'startingScore', kind: 'string', values: ['zero', 'own-index'] },
				{ name: 'isAnyNumberAdded', kind: 'boolean' },
			],
			defaultConfig: { sceneCount: 3, startingScore: 'zero', isAnyNumberAdded: false },
		});
		expect(choosableConfigOfAgent({ served: chosen, agentNumber: 0 })).toEqual({ fields: [{ name: 'greatestNumber', kind: 'integer', minimum: 1, maximum: 5 }], defaultConfig: { greatestNumber: 5 } });
		expect(choosableConfigOfApp(served)).toEqual({ fields: [], defaultConfig: {} });
		expect(configNamesOf(chosen)).toMatchObject({ defaultLocaleDirectory: 'en', directories: { en: { config: { sceneCount: { name: 'Scenes' } }, agentConfigs: [{ greatestNumber: { name: 'The greatest number' } }] } } });
		expect(Object.keys(configNamesOf(served).directories)).toEqual(['en', 'ja']);
	});

	it('fails for an app that is not valid, naming the file', () => {
		const broken = writePickUp('served-app-broken');
		writeFileSync(join(broken.appDirectory, 'metadata', 'ja', 'display-strings.json'), '{}');
		expect(Effect.runSync(Effect.flip(readServedApp(broken.appDirectory)))).toMatchObject({ _tag: 'InvalidApp', file: 'metadata/ja/display-strings.json' });
		broken.remove();
	});
});
