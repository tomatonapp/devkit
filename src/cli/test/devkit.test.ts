/**
 * The command that starts the devkit, as far as it reads what was typed. It
 * ends the process with an exit code, so it is run as a program: what it
 * refuses ends it with the usage (2), and what it takes goes on to start
 * the devkit, which an app id that is not the name of a folder stops before
 * anything listens (1), so no test here starts a server.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const CLI = fileURLToPath(new URL('../devkit.ts', import.meta.url));
const USAGE = 'usage: npm run devkit -- <app dir> <app id> [--artifacts <dir>] [--port <n>] [--sandbox-port <n>] [--agent-seconds <n>] [--scene-seconds <n>]';
/** An app directory, which the command takes as it is typed. */
const APP_DIRECTORY = 'dist';
/** An app id the devkit refuses as it starts, before it listens anywhere. */
const NOT_AN_APP_ID = '../elsewhere';

/** Runs the command with what was typed after it: its exit code and what it printed as an error. */
const run = (...typed: ReadonlyArray<string>) => {
	const result = spawnSync(process.execPath, [CLI, ...typed], { encoding: 'utf8', env: { ...process.env, NODE_NO_WARNINGS: '1' } });
	return { exitCode: result.status, err: result.stderr };
};

describe('--agent-seconds and --scene-seconds', () => {
	it.each([
		['1', '25'],
		['20', '1'],
	])('are taken as whole numbers of seconds, from 1 to 20 for an agent and from 1 to 25 for a scene, here %s and %s, and the devkit goes on to start', (agentSeconds, sceneSeconds) => {
		const started = run(APP_DIRECTORY, NOT_AN_APP_ID, '--agent-seconds', agentSeconds, '--scene-seconds', sceneSeconds);
		expect([started.exitCode, started.err.startsWith(`the devkit cannot start: "${NOT_AN_APP_ID}" is not an app id`)]).toEqual([1, true]);
	});

	it.each([
		['--scene-seconds', '0', 25],
		['--scene-seconds', '26', 25],
		['--scene-seconds', '2.5', 25],
		['--agent-seconds', '0', 20],
		['--agent-seconds', '21', 20],
		['--agent-seconds', '-1', 20],
		['--agent-seconds', 'ten', 20],
	])('refuse %s %s with the usage, which says why and that %s is the most', (option, written, mostSeconds) => {
		expect(run(APP_DIRECTORY, NOT_AN_APP_ID, option, written)).toEqual({ exitCode: 2, err: `${option} needs a whole number of seconds from 1 to ${mostSeconds}, the most the site allows\n${USAGE}\n` });
	});

	it('refuse an option given no number', () => {
		expect(run(APP_DIRECTORY, NOT_AN_APP_ID, '--scene-seconds')).toEqual({ exitCode: 2, err: `--scene-seconds needs a whole number of seconds from 1 to 25, the most the site allows\n${USAGE}\n` });
	});
});
