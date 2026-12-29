/**
 * The app the devkit serves: an app on this computer, read and
 * checked again each time a page asks for it, so that an app written
 * afresh shows on the next reload. The devkit knows nothing of how it was
 * built.
 */
import { agentIconFileOf, type AppFiles, type LocaleDirectory, type Manifest, readLocaleDirectories, readManifest, validateApp } from '@tomatonapp/tomaton-app';
import { readAppDirectory } from '@tomatonapp/tomaton-app/directory';
import { Effect } from 'effect';
import type { RoomPageApp } from '../shared/room_page_data.ts';
import { pngDataUrlOf } from './person_icon.ts';

/** An app read and checked: its files, and what the pages show of them. */
export type ServedApp = {
	readonly files: AppFiles;
	readonly manifest: Manifest;
	/** What the app says in each locale directory, by the directory's name. */
	readonly directories: ReadonlyMap<string, LocaleDirectory>;
};

/** The app in `directory`, read and checked. Fails with `UnreadableDirectory` or `InvalidApp`. */
export const readServedApp = Effect.fn('readServedApp')(function* (directory: string) {
	const files = yield* readAppDirectory(directory);
	yield* validateApp(files);
	const manifest = yield* readManifest(files);
	const served: ServedApp = { files, manifest, directories: yield* readLocaleDirectories({ files, manifest }) };
	return served;
});

/** What the app says in its default locale directory: the title and the agents' names the devkit's own pages show. */
const defaultWordsOf = ({ manifest, directories }: ServedApp) => directories.get(manifest.defaultLocaleDirectory);

/** The app's title, in its default locale directory. */
export const titleOf = (served: ServedApp): string => defaultWordsOf(served)?.displayStrings.app ?? 'The app';

/** Each agent of the app, by its number: its id, which is its number as the app files it (`schema/agents/<n>/`), and its name in the default locale directory. */
export const agentsOf = (served: ServedApp): ReadonlyArray<{ readonly id: string; readonly name: string }> =>
	Array.from({ length: served.manifest.agentCount }, (_, agentNumber) => ({ id: String(agentNumber), name: defaultWordsOf(served)?.displayStrings.agents[agentNumber] ?? `Agent ${agentNumber + 1}` }));

/** The words the room page is given: the manifest's map of locales, its default locale directory, and what each directory says, with its description, from which the page chooses what it shows and hands the session controller. */
export const roomAppOf = ({ manifest, directories }: ServedApp): RoomPageApp => ({
	localeDirectories: manifest.localeDirectories,
	defaultLocaleDirectory: manifest.defaultLocaleDirectory,
	directories: Object.fromEntries(directories),
});

/** The icon of agent `agentNumber`, `metadata/agent-icons/<n>.png`, as a data: URL; undefined for a number the app has no icon of, which a checked app never lacks. */
export const agentIconOf = ({ files, agentNumber }: { readonly files: AppFiles; readonly agentNumber: number }): string | undefined => {
	const bytes = files.get(agentIconFileOf(agentNumber));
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
