/**
 * The command that runs an app, run as a program in a folder this test
 * writes, with apps filed under its `tomaton-apps/` and `example-apps/`: what
 * it refuses, and an app written, served by the devkit on free ports, and
 * written again after a change to its folder.
 */
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validApp } from '@tomatonapp/tomaton-app/test';
import { afterAll, describe, expect, it } from 'vitest';

const CLI = fileURLToPath(new URL('../run_app.ts', import.meta.url));
const USAGE = 'usage: npm run tomaton-apps:run -- <app name or folder> [--port <n>] [--sandbox-port <n>] [--artifacts <dir>] [--agent-seconds <n>] [--scene-seconds <n>]';
/** The devkit's Vite takes a few seconds to start. */
const START_TIMEOUT_MS = 60_000;

/** The folder the command runs in, with the apps under its `tomaton-apps/` and `example-apps/`, as at the root of a clone of the devkit. */
const root = mkdtempSync(join(tmpdir(), 'tomaton-devkit-run-app-'));
afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

/** Writes an app's folder at `path` under `root`, from Pick Up's small app with no frontend built: its manifest when `hasManifest`, and a viewer when `hasViewer`; gives its path. */
const writeAppFolder = ({ path, hasManifest = true, hasViewer = true }: { readonly path: string; readonly hasManifest?: boolean; readonly hasViewer?: boolean }): string => {
	const appFolder = join(root, path);
	const files = new Map([...validApp()].filter(([file]) => !file.startsWith('frontend/') && (hasManifest || file !== 'manifest.json')));
	if (hasViewer) {
		files.set('fe/view/main.ts', new TextEncoder().encode('document.title = "Pick Up";\n'));
	}
	for (const [file, bytes] of files) {
		mkdirSync(dirname(join(appFolder, file)), { recursive: true });
		writeFileSync(join(appFolder, file), bytes);
	}
	return appFolder;
};

const pickUpFolder = writeAppFolder({ path: 'tomaton-apps/2026/01/pick-up' });
writeAppFolder({ path: 'tomaton-apps/2026/02/unwritten', hasManifest: false });
writeAppFolder({ path: 'tomaton-apps/2026/03/unbuilt', hasViewer: false });
writeAppFolder({ path: 'example-apps/unwritten-example', hasManifest: false });

/** Runs the command in `root` with what was typed after it, to its end: its exit code and what it printed as an error. */
const run = (...typed: ReadonlyArray<string>) => {
	const result = spawnSync(process.execPath, [CLI, ...typed], { cwd: root, encoding: 'utf8', env: { ...process.env, INIT_CWD: root, NODE_NO_WARNINGS: '1' } });
	return { exitCode: result.status, err: result.stderr };
};

/** Listens on `port` of this computer (0 for any free one), and gives the port, or `undefined` when it cannot be had; stops listening first. */
const portIfFree = (port: number): Promise<number | undefined> =>
	new Promise((resolveFree) => {
		const server = createServer();
		server.once('error', () => resolveFree(undefined));
		server.listen(port, 'localhost', () => {
			const address = server.address();
			server.close(() => resolveFree(typeof address === 'object' && address !== null ? address.port : undefined));
		});
	});

/** A port of this computer that is free now, with the one after it free too. */
const freePortBeforeAFreeOne = async (): Promise<number> => {
	for (;;) {
		const port = await portIfFree(0);
		if (port !== undefined && port < 65535 && (await portIfFree(port + 1)) !== undefined) {
			return port;
		}
	}
};

/** Waits until what `child` printed so far contains `text`, and gives all it printed. */
const printedOnceItSays = ({ child, text }: { readonly child: ChildProcess; readonly text: string }): Promise<string> =>
	new Promise((resolvePrinted, rejectPrinted) => {
		let printed = '';
		const listen = (chunk: Buffer): void => {
			printed += chunk.toString();
			if (printed.includes(text)) {
				child.stdout?.off('data', listen);
				resolvePrinted(printed);
			}
		};
		child.stdout?.on('data', listen);
		child.once('exit', (code) => rejectPrinted(new Error(`the command ended with ${code} before it said "${text}":\n${printed}`)));
	});

describe('what it refuses', () => {
	it.each([
		[[], 'give the name of an app, or its folder'],
		[['pick-up', 'unbuilt'], 'give one app, not also "unbuilt"'],
		[['pick-up', '--watch'], 'there is no option --watch'],
		[['pick-up', '--port', '0'], '--port needs a port number from 1 to 65535'],
		[['pick-up', '--artifacts'], '--artifacts needs the name of a directory'],
		[['pick-up', '--scene-seconds', '4'], '--scene-seconds needs a whole number of seconds from 1 to 3, the most the site allows'],
	])('%j, with why and the usage, ending with 2', (typed, reason) => {
		expect(run(...typed)).toEqual({ exitCode: 2, err: `${reason}\n${USAGE}\n` });
	});

	it('an app it cannot find, ending with 1', () => {
		expect(run('nothing-here')).toEqual({ exitCode: 1, err: 'there is no app called "nothing-here"\n' });
	});

	it('a folder with no manifest.json, saying it is not an app yet and what it needs to be run from the command line, ending with 1', () => {
		expect(run('unwritten')).toEqual({
			exitCode: 1,
			err: "unwritten is not an app yet (tomaton-apps/2026/02/unwritten/manifest.json is missing), so the devkit cannot serve it: an app's folder is laid out as the README of @tomatonapp/tomaton-app says. Once it has its manifest.json and its schema/, a session among its agents can be proceeded from the command line with npm run tomaton:start -- tomaton-apps/2026/02/unwritten <agent number>... [--seed <root seeds>]\n",
		});
	});

	it('finds an app by its name under example-apps/ too', () => {
		expect(run('unwritten-example').err).toMatch(/^unwritten-example is not an app yet \(example-apps\/unwritten-example\/manifest\.json is missing\)/u);
	});

	it('an app that cannot be built, saying why, ending with 1', () => {
		expect(run('unbuilt')).toEqual({
			exitCode: 1,
			err: 'tomaton-apps/2026/03/unbuilt/fe/view/main.tsx: the app has no viewer (fe/view/main.tsx or main.ts)\nunbuilt cannot be built, so it cannot be run\n',
		});
	});
});

describe('an app it runs', () => {
	let child: ChildProcess | undefined;
	afterAll(async () => {
		if (child !== undefined && child.exitCode === null) {
			const exited = new Promise((resolveExited) => child?.once('exit', resolveExited));
			child.kill('SIGTERM');
			await exited;
		}
	});

	it("is written to its dist/ and served under the name of its folder, the sandbox on the port after the first, and written again after a change to its folder", async () => {
		const port = await freePortBeforeAFreeOne();
		child = spawn(process.execPath, [CLI, pickUpFolder, '--port', String(port), '--artifacts', 'rooms'], { cwd: root, env: { ...process.env, INIT_CWD: root, NODE_NO_WARNINGS: '1' } });
		const started = await printedOnceItSays({ child, text: 'The app is built again when its folder' });
		expect(started).toMatch(/^pick-up built in tomaton-apps\/2026\/01\/pick-up\/dist:\n/u);
		expect(started).toContain(`The devkit serves the app in tomaton-apps/2026/01/pick-up/dist, its rooms kept in rooms/pick-up:\n  http://localhost:${port}/\n`);
		expect(started).toContain(`The frame is served from http://localhost:${port + 1}/.`);
		expect(started).toContain('The app is built again when its folder (tomaton-apps/2026/01/pick-up) changes.\n');
		const rooms = await fetch(`http://localhost:${port}/api/rooms`);
		expect(((await rooms.json()) as { readonly appId: string }).appId).toBe('pick-up');
		const builtAgain = printedOnceItSays({ child, text: 'Built: reload the page to see it.' });
		writeFileSync(join(pickUpFolder, 'fe', 'view', 'main.ts'), 'document.title = "Pick Up, again";\n');
		expect(await builtAgain).toContain('pick-up changed: building it again…\npick-up built in tomaton-apps/2026/01/pick-up/dist:\n');
	}, START_TIMEOUT_MS);
});
