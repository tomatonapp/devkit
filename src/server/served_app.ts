/**
 * The app the devkit serves: an app on this computer, read and
 * checked again each time a page asks for it, so that an app written
 * afresh shows on the next reload. The devkit knows nothing of how it was
 * built.
 */
import { join } from 'node:path';
import { type AppFiles, readApp, type ValidApp } from '@tomatonapp/tomaton-app';
import { readAppDirectory } from '@tomatonapp/tomaton-app/directory';
import { Effect } from 'effect';
import type { RoomPageApp } from '../shared/room_page_data.ts';
import { pngDataUrlOf } from './person_icon.ts';

/** An app read and checked: what the checks read of it, and its files. */
export type ServedApp = {
	readonly valid: ValidApp;
	readonly files: AppFiles;
};

/** The folder of an app that holds what the session is run with: `tomaton.json` and `agents/<n>.json`, a JSON directory as the artifacts read one. */
export const schemaDirectoryOf = (appDirectory: string): string => join(appDirectory, 'schema');

/** The app in `directory`, read and checked. Fails as `readAppDirectory` and `readApp` do. */
export const readServedApp = (directory: string) =>
	readAppDirectory(directory).pipe(Effect.flatMap((files) => readApp(files).pipe(Effect.map((valid): ServedApp => ({ valid, files })))));

/** What the app says in its default locale directory: the title and the agents' names the devkit's own pages show. */
const defaultWordsOf = (valid: ValidApp) => valid.directories.get(valid.manifest.defaultLocaleDirectory);

/** The app's title, in its default locale directory. */
export const titleOf = (valid: ValidApp): string => defaultWordsOf(valid)?.displayStrings.app ?? 'The app';

/** Each agent of the app, by its number: its id, which is its number as the app files it (`schema/agents/<n>.json`), and its name in the default locale directory. */
export const agentsOf = (valid: ValidApp): ReadonlyArray<{ readonly id: string; readonly name: string }> =>
	valid.agents.map((_, agentNumber) => ({ id: String(agentNumber), name: defaultWordsOf(valid)?.displayStrings.agents[agentNumber] ?? `Agent ${agentNumber + 1}` }));

/** The words the room page is given: the manifest's map of locales, its default locale directory, and what each directory says, with its description, from which the page chooses what it shows and hands the session controller. */
export const roomAppOf = (valid: ValidApp): RoomPageApp => ({
	localeDirectories: valid.manifest.localeDirectories,
	defaultLocaleDirectory: valid.manifest.defaultLocaleDirectory,
	directories: Object.fromEntries(valid.directories),
});

/** The icon of agent `agentNumber`, `metadata/agent-icons/<n>.png`, as a data: URL; undefined for a number the app has no icon of, which a checked app never lacks. */
export const agentIconOf = ({ files, agentNumber }: { readonly files: AppFiles; readonly agentNumber: number }): string | undefined => {
	const bytes = files.get(`metadata/agent-icons/${agentNumber}.png`);
	return bytes === undefined ? undefined : pngDataUrlOf(bytes);
};

/** The frontend's script and styles, as the app holds them; '' for styles it has none of. */
export const frontendOf = (files: AppFiles): { readonly script: string; readonly styles: string } => {
	const decoder = new TextDecoder();
	const textOf = (path: string): string => {
		const bytes = files.get(path);
		return bytes === undefined ? '' : decoder.decode(bytes);
	};
	return { script: textOf('frontend/script.js'), styles: textOf('frontend/styles.css') };
};
