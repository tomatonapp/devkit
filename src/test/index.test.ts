/**
 * What the devkit's source depends on: it keeps a session with
 * `@tomatonapp/session-service`, and imports nothing of `@tomatonapp/tomaton` itself;
 * and what each part of it may import (`index.ts`, "Reading order"):
 * `shared/`, what the server writes and the pages read, imports nothing of
 * Node's or of the browser's; `pages/`, the browser's code, nothing of Node's
 * or of the server's; `server/`, Node's, nothing of the pages' or of React;
 * `artifacts/` none of the three, but `session_in_database.ts` and
 * `async_session_in_database.ts`; those two, which proceed a session and
 * which the server, the artifacts and the command line share, nothing of the
 * devkit but each other; and nothing imports the pages but
 * the pages, since Vite is given them by its config.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import packageJson from '../../package.json' with { type: 'json' };
import * as devkit from '../index.ts';
import { isLinkedPackage } from './linked_packages.ts';

const SOURCE_FOLDER = fileURLToPath(new URL('..', import.meta.url));

/** Whether a source text imports from `@tomatonapp/tomaton` (and not from another package, such as `@tomatonapp/tomaton-app`). */
const isImportingFromTomaton = (text: string): boolean => /(?:\bfrom|\bimport)\s*\(?\s*['"]@tomatonapp\/tomaton(?:\/[^'"]*)?['"]/.test(text);

/** Every source file of the devkit, by its path from `src/`; the `test` folders, which hold the tests and their helpers, are left out. */
const sourceFilesIn = (folder: string): ReadonlyArray<string> =>
	readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/.test(file) && !file.split(sep).includes('test'));

/** The package an entry is of: `@tomatonapp/tomaton-app` for `@tomatonapp/tomaton-app/build`. */
const packageNameOf = (entry: string): string =>
	entry
		.split('/')
		.slice(0, 2)
		.join('/');

/** Where a file an entry was resolved to is: among a package's sources (`src/`, `.ts`), in its build (`dist/`, `.js`), or elsewhere. */
const readFromOf = (file: string): 'sources' | 'build' | 'elsewhere' => {
	if (/[/\\]src[/\\][^]*\.tsx?$/u.test(file)) {
		return 'sources';
	}
	if (/[/\\]dist[/\\][^]*\.js$/u.test(file)) {
		return 'build';
	}
	return 'elsewhere';
};

/** One import of a source file: what it names, and whether it imports types alone (`import type`, `export type`). */
type Import = { readonly specifier: string; readonly isTypeOnly: boolean };

/** A source text without its comments of `/* *\/` and its lines that are a comment, so that a word in a comment is not read as an import. */
const withoutCommentsOf = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');

/** Every import of a source text: `import ... from`, `export ... from`, `import '...'` and `import('...')`. */
const importsOf = (text: string): ReadonlyArray<Import> => {
	const code = withoutCommentsOf(text);
	const statements = [...code.matchAll(/\b(?:import|export)\s+(type\s+)?(?:[^'";]*?\bfrom\s*)?['"]([^'"]+)['"]/gu)].map(
		(match): Import => ({ specifier: match[2] ?? '', isTypeOnly: match[1] !== undefined }),
	);
	const dynamic = [...code.matchAll(/\bimport\(\s*['"]([^'"]+)['"]/gu)].map((match): Import => ({ specifier: match[1] ?? '', isTypeOnly: false }));
	return [...statements, ...dynamic];
};

/** A part of the devkit's source: one of its folders, `session_in_database.ts` with its async twin, or the other files at the top of `src/` (`start_devkit.ts`, `pages_server.ts`, `index.ts`), or what is outside `src/` (`vite.config.ts`). */
type Part = 'pages' | 'server' | 'shared' | 'artifacts' | 'cli' | 'session_in_database' | 'top' | 'outside';

/** The file that opens and proceeds a sync session in a database, and an async session's: a part of their own at the top of `src/`. */
const SESSION_IN_DATABASE_FILE = 'session_in_database.ts';
const ASYNC_SESSION_IN_DATABASE_FILE = 'async_session_in_database.ts';

/** The part a file is in, by its path from `src/`. */
const partOf = (file: string): Part => {
	if (file.startsWith('..')) {
		return 'outside';
	}
	if (file === SESSION_IN_DATABASE_FILE || file === ASYNC_SESSION_IN_DATABASE_FILE) {
		return 'session_in_database';
	}
	const [folder, ...rest] = file.split(sep);
	return rest.length === 0 ? 'top' : ((folder ?? 'top') as Part);
};

/** The part of the devkit a relative import of `file` names; undefined for an import of a package. */
const importedPartOf = ({ file, specifier }: { readonly file: string; readonly specifier: string }): Part | undefined =>
	specifier.startsWith('.') ? partOf(relative(SOURCE_FOLDER, join(SOURCE_FOLDER, dirname(file), specifier))) : undefined;

/** Whether `specifier` is the package `name`, or a path of it. */
const isOfPackage = ({ specifier, name }: { readonly specifier: string; readonly name: string }): boolean => specifier === name || specifier.startsWith(`${name}/`);

/** Each import of each source file of `parts`, with the file it is in. */
const importsOfParts = (parts: ReadonlyArray<Part>): ReadonlyArray<Import & { readonly file: string }> =>
	sourceFilesIn(SOURCE_FOLDER)
		.filter((file) => parts.includes(partOf(file)))
		.flatMap((file) => importsOf(readFileSync(join(SOURCE_FOLDER, file), 'utf8')).map((imported) => ({ ...imported, file })));

/** The imports of the files of `parts` that name one of `forbiddenParts`, as `<file> imports <specifier>`. */
const importsOfForbiddenParts = ({ parts, forbiddenParts }: { readonly parts: ReadonlyArray<Part>; readonly forbiddenParts: ReadonlyArray<Part> }): ReadonlyArray<string> =>
	importsOfParts(parts)
		.filter(({ file, specifier }) => {
			const part = importedPartOf({ file, specifier });
			return part !== undefined && forbiddenParts.includes(part);
		})
		.map(({ file, specifier }) => `${file} imports ${specifier}`);

/** The imports of packages by the files of `parts` that `isAllowed` refuses, as `<file> imports <specifier>`. */
const importsOfPackagesRefused = ({ parts, isAllowed }: { readonly parts: ReadonlyArray<Part>; readonly isAllowed: (imported: Import) => boolean }): ReadonlyArray<string> =>
	importsOfParts(parts)
		.filter((imported) => !imported.specifier.startsWith('.') && !isAllowed(imported))
		.map(({ file, specifier }) => `${file} imports ${specifier}`);

/** Whether `specifier` is React's, TanStack's, Astryx's or Vite's: what only the browser's code, or the top that starts Vite, imports. */
const isOfBrowserOrVite = (specifier: string): boolean =>
	['react', 'react-dom', 'vite'].some((name) => isOfPackage({ specifier, name })) || specifier.startsWith('@tanstack/') || specifier.startsWith('@astryxdesign/');

describe('the devkit', () => {
	it('imports nothing of @tomatonapp/tomaton outside its tests: a session is kept with @tomatonapp/session-service, which exports again what its interface mentions', () => {
		const files = sourceFilesIn(SOURCE_FOLDER);
		expect(files).toContain(join('artifacts', 'artifacts.ts'));
		expect(files.filter((file) => isImportingFromTomaton(readFileSync(join(SOURCE_FOLDER, file), 'utf8')))).toEqual([]);
	});

	it("exports the tree the room page's description is read into for the apps' tests, a file that imports react-markdown's own parser and nothing of the pages, so Node runs it", () => {
		const reader = packageJson.exports['./description']['tomatonapp-sources'];
		expect(reader).toBe('./src/pages/room_page/description/description_tree.ts');
		expect(importsOf(readFileSync(join(SOURCE_FOLDER, '..', reader), 'utf8')).map(({ specifier }) => specifier)).toEqual(['mdast', 'remark-gfm', 'remark-parse', 'unified', 'mdast']);
	});

	it('takes an app from @tomatonapp/tomaton-app and a session from @tomatonapp/session-service, and depends on neither @tomatonapp/tomaton nor a first version', () => {
		const ours = Object.keys({ ...packageJson.dependencies, ...packageJson.devDependencies }).filter((name) => name.startsWith('@tomatonapp/'));
		expect(ours).toEqual(['@tomatonapp/session-controller', '@tomatonapp/session-service', '@tomatonapp/tomaton-app']);
	});

	it('tells the two packages apart: an import of @tomatonapp/tomaton-app or @tomatonapp/session-service is not one of @tomatonapp/tomaton', () => {
		const imports = ["import { readManifest } from '@tomatonapp/tomaton-app';", "import { AUDIENCE } from '@tomatonapp/session-service';", "import { makeTomaton } from '@tomatonapp/tomaton';"];
		expect(imports.map(isImportingFromTomaton)).toEqual([false, false, true]);
	});
});

describe('the package', () => {
	it('names, for each entry, its built files, and its sources under the condition `tomatonapp-sources`', () => {
		expect(Object.keys(packageJson.exports)).toEqual(['.', './session-in-database', './async-session-in-database', './description']);
		for (const targets of Object.values(packageJson.exports)) {
			const built = targets['tomatonapp-sources']
				.replace('./src/', './dist/')
				.replace(/\.ts$/u, '');
			expect(targets).toEqual({ 'tomatonapp-sources': targets['tomatonapp-sources'], types: `${built}.d.ts`, default: `${built}.js` });
		}
	});

	it('is cloned, not installed: it names no programs and no files of a package', () => {
		expect(packageJson).not.toHaveProperty('bin');
		expect(packageJson).not.toHaveProperty('files');
	});

	it("has the commands of the repository the packages are developed in, under the same names: its own run their sources, and the others the programs of tomaton-app", () => {
		const ownCommands = {
			devkit: 'node src/cli/devkit.ts',
			'tomaton-apps:run': 'node src/cli/run_app.ts',
			'tomaton:start': 'node src/cli/session_start.ts',
			'tomaton:continue': 'node src/cli/session_continue.ts',
			'tomaton:view': 'node src/cli/session_view.ts',
			'tomaton:record': 'node src/cli/session_record.ts',
		};
		expect(packageJson.scripts).toMatchObject({
			...ownCommands,
			'tomaton-apps:build': 'tomaton-app-build',
			'tomaton-apps:typecheck': 'tomaton-app-typecheck',
			'tomaton-apps:test': 'vitest run --config vitest.apps.config.ts',
			'tomaton-app:validate': 'tomaton-app-validate',
			'tomaton-app:types': 'tomaton-app-types',
		});
		const sources = Object.values(ownCommands).map((command) => join(SOURCE_FOLDER, '..', command.replace('node ', '')));
		expect(sources.filter((file) => !existsSync(file))).toEqual([]);
	});

	it("carries the libraries an app's frontend and tests import, React no longer a peer", () => {
		const carried = { ...packageJson.dependencies, ...packageJson.devDependencies };
		expect(Object.keys(carried)).toEqual(expect.arrayContaining(['react', 'react-dom', 'motion', 'three', '@types/three', 'phaser', 'vitest']));
		expect(packageJson).not.toHaveProperty('peerDependencies');
	});

	it('reads each package it imports from its sources where that package is linked, not from what its build wrote, and from its build where it is installed', () => {
		const entries = [
			'@tomatonapp/tomaton-app',
			'@tomatonapp/tomaton-app/app-folder',
			'@tomatonapp/tomaton-app/build',
			'@tomatonapp/tomaton-app/directory',
			'@tomatonapp/tomaton-app/test',
			'@tomatonapp/session-service',
			'@tomatonapp/session-service/node',
			'@tomatonapp/session-controller',
			'@tomatonapp/session-controller/messages',
			'@tomatonapp/session-controller/live-session-message',
			'@tomatonapp/session-controller/async-room-messages',
		];
		for (const entry of entries) {
			const file = fileURLToPath(import.meta.resolve(entry));
			const expected = isLinkedPackage(packageNameOf(entry)) ? 'sources' : 'build';
			expect({ readFrom: readFromOf(file), isThere: existsSync(file) }, entry).toEqual({ readFrom: expected, isThere: true });
		}
	});
});

describe('the entry', () => {
	it('exports the time limits whoever starts the devkit gives it unless told to make them shorter: 3 seconds each for a scene and an agent\'s question', () => {
		expect(devkit.DEFAULT_TIME_LIMITS).toEqual({ millisecondsForScene: 3_000, millisecondsForAgentQuestion: 3_000 });
	});

	it("exports what an async app's tests proceed a whole session with", () => {
		expect([devkit.openAsyncSessionInDatabase, devkit.performTickWithAgents, devkit.proceedAsyncSession, devkit.readAsyncSessionShownTo].map((exported) => typeof exported)).toEqual(['function', 'function', 'function', 'function']);
	});
});

describe('importsOf', () => {
	it('reads every kind of import, and whether it imports types alone, and none in a comment', () => {
		const text = [
			"import { a } from './a.ts';",
			"import type { B } from 'b';",
			'import {\n\tc,\n\td,\n} from "c";',
			"export { e } from '../e.ts';",
			"export type { F } from './f.ts';",
			"import './g.css';",
			"const h = await import('h');",
			"/** It does not import 'i'. */",
			"// import { j } from 'j';",
			"export const k = 'k';",
		].join('\n');
		expect(importsOf(text)).toEqual([
			{ specifier: './a.ts', isTypeOnly: false },
			{ specifier: 'b', isTypeOnly: true },
			{ specifier: 'c', isTypeOnly: false },
			{ specifier: '../e.ts', isTypeOnly: false },
			{ specifier: './f.ts', isTypeOnly: true },
			{ specifier: './g.css', isTypeOnly: false },
			{ specifier: 'h', isTypeOnly: false },
		]);
	});
});

describe('shared/', () => {
	it('imports nothing of the devkit but itself', () => {
		expect(importsOfForbiddenParts({ parts: ['shared'], forbiddenParts: ['pages', 'server', 'artifacts', 'cli', 'session_in_database', 'top', 'outside'] })).toEqual([]);
	});

	it("imports Effect, and the session controller's types, and no other package: nothing of Node's, of the browser's or of Vite's", () => {
		const isAllowed = ({ specifier, isTypeOnly }: Import): boolean => isOfPackage({ specifier, name: 'effect' }) || (specifier === '@tomatonapp/session-controller' && isTypeOnly);
		expect(importsOfParts(['shared']).length).toBeGreaterThan(0);
		expect(importsOfPackagesRefused({ parts: ['shared'], isAllowed })).toEqual([]);
	});
});

describe('pages/', () => {
	it("imports nothing of the devkit but itself and shared/: nothing of the server's, the artifacts' or the command line's", () => {
		expect(importsOfForbiddenParts({ parts: ['pages'], forbiddenParts: ['server', 'artifacts', 'cli', 'session_in_database', 'top', 'outside'] })).toEqual([]);
	});

	it("imports React, TanStack's router, Astryx and its neutral theme, Effect, the session controller, and react-markdown with the parser it reads a description with, and no other package: nothing of Node's or of Vite's", () => {
		const isAllowed = ({ specifier }: Import): boolean =>
			[
				'react',
				'react-dom',
				'@tanstack/react-router',
				'@astryxdesign/core',
				'@astryxdesign/theme-neutral',
				'effect',
				'@tomatonapp/session-controller',
				'react-markdown',
				'remark-gfm',
				'remark-parse',
				'unified',
				'mdast',
			].some((name) => isOfPackage({ specifier, name }));
		expect(importsOfPackagesRefused({ parts: ['pages'], isAllowed })).toEqual([]);
	});
});

describe('server/', () => {
	it('imports nothing of the pages, the top or the command line', () => {
		expect(importsOfForbiddenParts({ parts: ['server'], forbiddenParts: ['pages', 'cli', 'top', 'outside'] })).toEqual([]);
	});

	it("imports nothing of React's, TanStack's, Astryx's or Vite's", () => {
		expect(importsOfPackagesRefused({ parts: ['server'], isAllowed: ({ specifier }) => !isOfBrowserOrVite(specifier) })).toEqual([]);
	});
});

describe('artifacts/', () => {
	it('imports nothing of the devkit but itself, session_in_database.ts and its async twin', () => {
		expect(importsOfForbiddenParts({ parts: ['artifacts'], forbiddenParts: ['pages', 'server', 'shared', 'cli', 'top', 'outside'] })).toEqual([]);
	});
});

describe('session_in_database.ts and async_session_in_database.ts', () => {
	it('import nothing of the devkit but each other, and no package but the session service and Effect, so an app\'s tests run them as they are', () => {
		expect(importsOfParts(['session_in_database']).length).toBeGreaterThan(0);
		expect(importsOfForbiddenParts({ parts: ['session_in_database'], forbiddenParts: ['pages', 'server', 'shared', 'artifacts', 'cli', 'top', 'outside'] })).toEqual([]);
		const isAllowed = ({ specifier }: Import): boolean => ['effect', '@tomatonapp/session-service'].some((name) => isOfPackage({ specifier, name }));
		expect(importsOfPackagesRefused({ parts: ['session_in_database'], isAllowed })).toEqual([]);
	});

	it('are the entries @tomatonapp/devkit/session-in-database and @tomatonapp/devkit/async-session-in-database', () => {
		expect(packageJson.exports['./session-in-database']['tomatonapp-sources']).toBe(`./src/${SESSION_IN_DATABASE_FILE}`);
		expect(packageJson.exports['./async-session-in-database']['tomatonapp-sources']).toBe(`./src/${ASYNC_SESSION_IN_DATABASE_FILE}`);
	});
});

describe('the top and the command line', () => {
	it('import nothing of the pages, which Vite is given by its config', () => {
		expect(importsOfForbiddenParts({ parts: ['top', 'cli'], forbiddenParts: ['pages'] })).toEqual([]);
	});
});
