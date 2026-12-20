/**
 * Whether a package the devkit imports is linked (a workspace, or `npm link`),
 * and so read from its sources, or installed, and so read from its build:
 * the tests that say where a package is read from expect each by this.
 */
import { existsSync, lstatSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The devkit's folder. */
const DEVKIT_FOLDER = fileURLToPath(new URL('../..', import.meta.url));

/** The folder `node_modules/<name>` of the nearest folder from `folder` up that has one, where Node finds the package `name`. */
const folderInNodeModules = ({ name, folder }: { readonly name: string; readonly folder: string }): string => {
	const found = join(folder, 'node_modules', name);
	if (existsSync(found) || dirname(folder) === folder) {
		return found;
	}
	return folderInNodeModules({ name, folder: dirname(folder) });
};

/** Whether the package `name` is linked: its folder in `node_modules` is a link to a folder outside it. */
export const isLinkedPackage = (name: string): boolean => lstatSync(folderInNodeModules({ name, folder: DEVKIT_FOLDER })).isSymbolicLink();
