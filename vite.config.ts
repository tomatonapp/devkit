/**
 * The Vite config of the devkit's pages (`src/pages/`), which Vite's dev server
 * serves from its sources and reloads when one changes. `src/pages_server.ts`
 * starts Vite with it, adding what is only known as the devkit starts, when
 * the devkit runs from its sources. `vite build` builds the pages with it into
 * `dist/built_pages/`, which an installed devkit serves as files.
 *
 * The session controller is read from its sources where Node reads it so (where
 * it is linked and Node is told the condition `tomatonapp-sources` of its
 * `exports`), and from its built files otherwise: an installed copy has no
 * sources, and Vite's build does not fall back on the built files by itself.
 *
 * What Vite may read is the pages, `src/shared/`, the session controller's
 * sources, Astryx's and its theme's packages (their stylesheets and fonts,
 * which are read as files) and its own cache: the pages' folder is its root, and
 * anything else, the server and the artifacts included, is refused (403).
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tanstackRouterGenerator } from '@tanstack/router-plugin/vite';
import { defaultClientConditions, defineConfig } from 'vite';

const DEVKIT_DIRECTORY = dirname(fileURLToPath(import.meta.url));

/** The pages' folder, which is Vite's root. */
export const PAGES_DIRECTORY = join(DEVKIT_DIRECTORY, 'src', 'pages');

/** The folder of a module's entry, as Node finds it (a workspace's real folder, not its link in `node_modules`). */
const folderOfModule = (specifier: string): string => dirname(fileURLToPath(import.meta.resolve(specifier)));

/** The folder of the package `specifier` names: the nearest folder above its entry that holds a `package.json`. */
const packageFolderOf = (specifier: string): string => {
	let folder = folderOfModule(specifier);
	while (!existsSync(join(folder, 'package.json')) && dirname(folder) !== folder) {
		folder = dirname(folder);
	}
	return folder;
};

/** The packages of Astryx the pages are drawn with, whose stylesheets and fonts Vite serves as files. */
export const ASTRYX_FOLDERS = [packageFolderOf('@astryxdesign/core'), packageFolderOf('@astryxdesign/theme-neutral')];

/** Whether Node reads the session controller from its sources, which the pages then read too. */
const SESSION_CONTROLLER_FROM_SOURCES = import.meta.resolve('@tomatonapp/session-controller').endsWith('.ts');

/** Where `vite build` writes the pages, beside what TypeScript's build writes: `pages_server.ts` serves them from there once built. */
export const BUILT_PAGES_DIRECTORY = join(DEVKIT_DIRECTORY, 'dist', 'built_pages');

/** Where Vite keeps the libraries the scripts import, made once: in the devkit's own `node_modules`, which git ignores. */
const CACHE_DIRECTORY = join(DEVKIT_DIRECTORY, 'node_modules', '.vite');

/**
 * How TanStack's generator writes the route tree: from the files of
 * `routes/`, into `routeTree.gen.ts` beside it, in this repository's style
 * (single quotes, semicolons, imports that end in `.tsx`), keeping what it
 * writes on the way in the devkit's own `node_modules`, and saying nothing.
 */
export const ROUTE_TREE = {
	target: 'react',
	routesDirectory: join(PAGES_DIRECTORY, 'routes'),
	generatedRouteTree: join(PAGES_DIRECTORY, 'routeTree.gen.ts'),
	tmpDir: join(DEVKIT_DIRECTORY, 'node_modules', '.tanstack', 'tmp'),
	quoteStyle: 'single',
	semicolons: true,
	addExtensions: true,
	disableLogging: true,
} as const;

export default defineConfig({
	root: PAGES_DIRECTORY,
	appType: 'spa',
	cacheDir: CACHE_DIRECTORY,
	logLevel: 'warn',
	clearScreen: false,
	plugins: [tanstackRouterGenerator(ROUTE_TREE)],
	resolve: { conditions: SESSION_CONTROLLER_FROM_SOURCES ? ['tomatonapp-sources', ...defaultClientConditions] : [...defaultClientConditions] },
	build: { outDir: BUILT_PAGES_DIRECTORY, emptyOutDir: true },
	server: {
		host: 'localhost',
		strictPort: true,
		fs: {
			strict: true,
			allow: [PAGES_DIRECTORY, join(DEVKIT_DIRECTORY, 'src', 'shared'), folderOfModule('@tomatonapp/session-controller'), ...ASTRYX_FOLDERS, CACHE_DIRECTORY],
		},
	},
});
