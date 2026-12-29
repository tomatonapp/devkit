/**
 * Runs an app on this computer, with people among its agents through the
 * app's own UX: it writes the app into its `dist/` (`buildApp` of
 * `@tomatonapp/tomaton-app/build`), starts the devkit for it, and writes it again
 * after each change to its folder, so that a reload shows an edit.
 *
 *   npm run tomaton-apps:run -- <app name or folder> [--port <n>] [--sandbox-port <n>] [--artifacts <dir>] [--agent-seconds <n>] [--scene-seconds <n>]
 *
 * The app is given by its folder, or by its name under `tomaton-apps/` or
 * `example-apps/` of the folder it runs in (`requireAppFolder`), and the name
 * of its folder is its app id. Only an app whose folder has its `manifest.json` is run: the devkit
 * serves what the site will serve, a checked app. The sandbox's port is the one after `--port`
 * unless `--sandbox-port` names another; the other options are those of
 * `devkit.ts`. Exits with 1 when the app cannot be found or built or the
 * devkit cannot start, and with 2 when the command was not understood.
 */
import { existsSync, watch } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';
import { APPS_FOLDERS, messageOfAppFolderFailure, requireAppFolder, shownPath } from '@tomatonapp/tomaton-app/app-folder';
import { buildApp, builtAppInWords, messageOfBuildFailure } from '@tomatonapp/tomaton-app/build';
import { Console, Effect } from 'effect';
import { DEFAULT_ARTIFACT_DIRECTORY } from '../artifacts/artifacts.ts';
import type { TimeLimits } from '../session_in_database.ts';
import { DEFAULT_PORT, DEFAULT_TIME_LIMITS, devkitStartedInWords, startDevkit } from '../start_devkit.ts';

const USAGE = 'usage: npm run tomaton-apps:run -- <app name or folder> [--port <n>] [--sandbox-port <n>] [--artifacts <dir>] [--agent-seconds <n>] [--scene-seconds <n>]';

/** How long after a change the app is written again, so that one save of several files builds it once, in milliseconds. */
const REBUILD_DELAY_MILLISECONDS = 400;

// `npm run` moves to the folder of the package.json; paths are meant from where the command was typed.
const startedIn = process.env.INIT_CWD ?? process.cwd();

/** Prints `message` and ends the command with `code`. */
const exitWithMessage = ({ message, code }: { readonly message: string; readonly code: number }): never => {
	console.error(message);
	process.exit(code);
};

/** Prints why the command was not understood, and how it is used, and ends it with 2. */
const exitWithUsage = (reason: string): never => exitWithMessage({ message: `${reason}\n${USAGE}`, code: 2 });

/** A port as it was typed, read; ends the command when it is not one. */
const readPort = ({ option, written }: { readonly option: string; readonly written: string | undefined }): number => {
	const port = Number(written);
	return written === undefined || written.trim() === '' || !Number.isInteger(port) || port < 1 || port > 65535 ? exitWithUsage(`${option} needs a port number from 1 to 65535`) : port;
};

/** A number of seconds as it was typed, read, in milliseconds; ends the command when it is not a whole number from 1 to `mostMilliseconds` in seconds, the most the site allows. */
const readSecondsAsMilliseconds = ({ option, written, mostMilliseconds }: { readonly option: string; readonly written: string | undefined; readonly mostMilliseconds: number }): number => {
	const seconds = Number(written);
	const mostSeconds = mostMilliseconds / 1_000;
	return written === undefined || written.trim() === '' || !Number.isInteger(seconds) || seconds < 1 || seconds > mostSeconds
		? exitWithUsage(`${option} needs a whole number of seconds from 1 to ${mostSeconds}, the most the site allows`)
		: seconds * 1_000;
};

/** What was typed after the command, read: the app, the ports, the artifact directory, and how long an agent's question and a scene may take. Ends the command when it was not understood. */
const readArguments = (words: ReadonlyArray<string>) => {
	let givenApp: string | undefined;
	let port = DEFAULT_PORT;
	let sandboxPort: number | undefined;
	let artifactDirectory = DEFAULT_ARTIFACT_DIRECTORY;
	let timeLimits: TimeLimits = DEFAULT_TIME_LIMITS;
	for (let index = 0; index < words.length; index++) {
		const word = words[index] ?? '';
		if (word === '--port') {
			port = readPort({ option: word, written: words[++index] });
		} else if (word === '--sandbox-port') {
			sandboxPort = readPort({ option: word, written: words[++index] });
		} else if (word === '--agent-seconds') {
			timeLimits = { ...timeLimits, millisecondsForAgentQuestion: readSecondsAsMilliseconds({ option: word, written: words[++index], mostMilliseconds: DEFAULT_TIME_LIMITS.millisecondsForAgentQuestion }) };
		} else if (word === '--scene-seconds') {
			timeLimits = { ...timeLimits, millisecondsForScene: readSecondsAsMilliseconds({ option: word, written: words[++index], mostMilliseconds: DEFAULT_TIME_LIMITS.millisecondsForScene }) };
		} else if (word === '--artifacts') {
			const written = words[++index];
			artifactDirectory = written === undefined || written === '' || written.startsWith('--') ? exitWithUsage('--artifacts needs the name of a directory') : resolve(startedIn, written);
		} else if (word.startsWith('--')) {
			exitWithUsage(`there is no option ${word}`);
		} else if (givenApp === undefined) {
			givenApp = word;
		} else {
			exitWithUsage(`give one app, not also "${word}"`);
		}
	}
	if (givenApp === undefined) {
		return exitWithUsage('give the name of an app, or its folder');
	}
	return { givenApp, port, sandboxPort: sandboxPort ?? port + 1, artifactDirectory, timeLimits };
};

/** The folder of the app `givenApp`, read; ends the command when there is no such app. */
const readAppFolder = (givenApp: string): string =>
	Effect.runSync(
		requireAppFolder({ given: givenApp, startedIn, appsFolders: APPS_FOLDERS }).pipe(
			Effect.catch((failure) => Effect.sync(() => exitWithMessage({ message: messageOfAppFolderFailure(failure), code: 1 }))),
		),
	);

/** Ends the command, saying so plainly, when `appFolder` has no `manifest.json`: the devkit serves apps alone. */
const checkHasManifest = ({ appFolder, appId }: { readonly appFolder: string; readonly appId: string }): void => {
	if (!existsSync(join(appFolder, 'manifest.json'))) {
		exitWithMessage({
			message: `${appId} is not an app yet (${shownPath(join(appFolder, 'manifest.json'))} is missing), so the devkit cannot serve it: an app's folder is laid out as the README of @tomatonapp/tomaton-app says. Once it has its manifest.json and its schema/, a session among its agents can be proceeded from the command line with npm run tomaton:start -- ${shownPath(appFolder)} <agent number>... [--seed <root seeds>]`,
			code: 1,
		});
	}
};

/** Writes the app in `appFolder` to `appDirectory`, its `dist/`, saying what it wrote or why it could not; gives back whether it wrote it. */
const writeAppToDist = ({ appFolder, appDirectory }: { readonly appFolder: string; readonly appDirectory: string }): Promise<boolean> =>
	Effect.runPromise(
		buildApp({ appFolder, outDirectory: appDirectory }).pipe(
			Effect.flatMap((files) => Console.log(builtAppInWords({ appName: basename(appFolder), files, outDirectory: appDirectory }))),
			Effect.as(true),
			Effect.catch((failure) => Console.error(messageOfBuildFailure(failure)).pipe(Effect.as(false))),
			Effect.catchDefect((defect) => Console.error(`${shownPath(appDirectory)}: cannot be written (${defect instanceof Error ? defect.message : String(defect)})`).pipe(Effect.as(false))),
		),
	);

/** Whether a change at `path`, from the app's folder, is one the app is made from: not its `dist/`, nor what is hidden or installed. */
const isChangeToSource = (path: string): boolean => {
	const parts = path.split(sep);
	return parts[0] !== 'dist' && !parts.some((part) => part.startsWith('.') || part === 'node_modules');
};

/**
 * Writes the app again after each change to its folder, one at a time: a
 * change while it is being written writes it once more after. An app that
 * cannot be written leaves the one written before.
 */
const rebuildOnChange = ({ appFolder, appDirectory, appId }: { readonly appFolder: string; readonly appDirectory: string; readonly appId: string }): void => {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let isBuilding = false;
	let isAskedAgain = false;
	const buildNow = (): void => {
		if (isBuilding) {
			isAskedAgain = true;
			return;
		}
		isBuilding = true;
		console.log(`\n${appId} changed: building it again…`);
		void writeAppToDist({ appFolder, appDirectory }).then((isWritten) => {
			console.log(isWritten ? 'Built: reload the page to see it.' : 'The app was not written: the one before is still served.');
			isBuilding = false;
			if (isAskedAgain) {
				isAskedAgain = false;
				buildNow();
			}
		});
	};
	watch(appFolder, { recursive: true }, (_, path) => {
		if (path === null || !isChangeToSource(path)) {
			return;
		}
		clearTimeout(timer);
		timer = setTimeout(buildNow, REBUILD_DELAY_MILLISECONDS);
	});
};

/** Whether the devkit could not start because a port was in use. */
const isPortInUse = (error: unknown): boolean => error instanceof Error && 'code' in error && error.code === 'EADDRINUSE';

const { givenApp, port, sandboxPort, artifactDirectory, timeLimits } = readArguments(process.argv.slice(2));
const appFolder = readAppFolder(givenApp);
const appId = basename(appFolder);
checkHasManifest({ appFolder, appId });
const appDirectory = join(appFolder, 'dist');
if (!(await writeAppToDist({ appFolder, appDirectory }))) {
	exitWithMessage({ message: `${appId} cannot be built, so it cannot be run`, code: 1 });
}
try {
	const devkit = await startDevkit({ appDirectory, appId, artifactDirectory, port, sandboxPort, timeLimits });
	console.log(devkitStartedInWords({ ...devkit, appDirectory: shownPath(appDirectory), roomsDirectory: shownPath(join(artifactDirectory, appId)) }));
	console.log(`The app is built again when its folder (${shownPath(appFolder)}) changes.`);
} catch (error) {
	exitWithMessage({ message: isPortInUse(error) ? 'a port is in use: give others with --port <n> and --sandbox-port <n>' : `the devkit cannot start: ${error instanceof Error ? error.message : String(error)}`, code: 1 });
}
rebuildOnChange({ appFolder, appDirectory, appId });
