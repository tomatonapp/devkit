#!/usr/bin/env node
/**
 * Starts the devkit on this computer, for an app.
 *
 *   tomaton-devkit <app dir> <app id> [--artifacts <dir>] [--port <n>] [--sandbox-port <n>] [--agent-seconds <n>] [--scene-seconds <n>]
 *
 * `<app dir>` is an app (its `dist/`), and `<app id>` the
 * app's id, which names the folder of the artifact directory its rooms are
 * kept in. `--agent-seconds` and `--scene-seconds` make shorter how long an
 * agent's question and a scene of a room may take, from 1 second to the 20 and
 * the 25 of `DEFAULT_TIME_LIMITS`, the most the site allows, which hold
 * unless given.
 * Exits with 1 when it cannot start, and 2 when the command was not
 * understood.
 */
import { resolve } from 'node:path';
import { DEFAULT_ARTIFACT_DIRECTORY } from '../artifacts/artifacts.ts';
import type { TimeLimits } from '../session_in_database.ts';
import { DEFAULT_PORT, DEFAULT_SANDBOX_PORT, DEFAULT_TIME_LIMITS, devkitStartedInWords, startDevkit } from '../start_devkit.ts';

const USAGE = 'usage: tomaton-devkit <app dir> <app id> [--artifacts <dir>] [--port <n>] [--sandbox-port <n>] [--agent-seconds <n>] [--scene-seconds <n>]';

// `npm run` moves to the folder of the package.json; paths are meant from where the command was typed.
const startedIn = process.env.INIT_CWD ?? process.cwd();

/** Prints why the command was not understood, and how it is used, and ends it with 2. */
const exitWithUsage = (reason: string): never => {
	console.error(`${reason}\n${USAGE}`);
	process.exit(2);
};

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

/** What was typed after the command, read. Ends the command when it was not understood. */
const readArguments = (words: ReadonlyArray<string>) => {
	const typed: Array<string> = [];
	let artifactDirectory = DEFAULT_ARTIFACT_DIRECTORY;
	let port = DEFAULT_PORT;
	let sandboxPort = DEFAULT_SANDBOX_PORT;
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
		} else {
			typed.push(word);
		}
	}
	const [appDirectory, appId, ...others] = typed;
	if (appDirectory === undefined || appId === undefined || others.length > 0) {
		return exitWithUsage('give the app directory and the app id');
	}
	return { appDirectory: resolve(startedIn, appDirectory), appId, artifactDirectory, port, sandboxPort, timeLimits };
};

const options = readArguments(process.argv.slice(2));
try {
	const devkit = await startDevkit(options);
	console.log(devkitStartedInWords({ ...options, ...devkit, roomsDirectory: resolve(options.artifactDirectory, options.appId) }));
} catch (error) {
	console.error(`the devkit cannot start: ${error instanceof Error ? error.message : String(error)}`);
	process.exit(1);
}
