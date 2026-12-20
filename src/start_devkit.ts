/**
 * Starts the devkit, all of it in this one process: the server (the `/api/`
 * addresses on a free port of this computer, and the sandbox on the second
 * port), then Vite over the pages on the first port, in front, passing
 * `/api/` on to the server.
 *
 *   browser ── first port (5181)   Vite: the pages, from their sources with hot reload, or built when installed ── /api/ ──▶ the server
 *   browser ── second port (5182)  the server: the sandbox, the frame's page
 */
import type { TimeLimits } from './session_in_database.ts';
import { startPagesServer } from './pages_server.ts';
import { roomsFolderOf } from './server/proxy/proxy.ts';
import { startServers } from './server/server.ts';

/** The port of the devkit's own pages when none is given. */
export const DEFAULT_PORT = 5181;

/** The port of the sandbox when none is given: the one after the pages'. */
export const DEFAULT_SANDBOX_PORT = 5182;

/** How long a scene, the start of a session too, and an agent's question of a room may take when the command says nothing, and the most it may ask: 25 seconds for a scene and 20 for an agent's question, the site's limits, so that an author meets them here first. */
export const DEFAULT_TIME_LIMITS: TimeLimits = { millisecondsForScene: 25_000, millisecondsForAgentQuestion: 20_000 };

export type DevkitOptions = {
	/** The app it serves: an app's `dist/`. */
	readonly appDirectory: string;
	/** The app's id, which names the folder of its rooms and is the first part of a room's address. */
	readonly appId: string;
	/** The directory the folder of the app's rooms is in, `<artifact directory>/<app id>`, which is made when the first room is opened. */
	readonly artifactDirectory: string;
	/** The first port, the devkit's pages'; 0 for any free one. */
	readonly port: number;
	/** The sandbox's port; 0 for any free one. */
	readonly sandboxPort: number;
	/** How long a scene, the start of a session too, and an agent's question of a room may take: `DEFAULT_TIME_LIMITS` unless the command makes them shorter. */
	readonly timeLimits: TimeLimits;
};

/** A devkit that runs: the addresses of its two ports, and what stops it. */
export type RunningDevkit = {
	readonly siteOrigin: string;
	readonly sandboxOrigin: string;
	/** Whether the devkit's pages reload when their sources change, as they do where it runs from its sources. */
	readonly reloadsWhenEdited: boolean;
	readonly close: () => Promise<void>;
};

/** Starts the devkit: the server, then Vite in front of it. Fails when the app id is not the name of a folder, or a port cannot be had, having stopped what it started. */
export const startDevkit = async ({ appDirectory, appId, artifactDirectory, port, sandboxPort, timeLimits }: DevkitOptions): Promise<RunningDevkit> => {
	const rooms = roomsFolderOf({ artifactDirectory, appId });
	const servers = await startServers({ appDirectory, rooms, sandboxPort, timeLimits });
	const pagesServer = await startPagesServer({ port, apiOrigin: servers.apiOrigin, sandboxOrigin: servers.sandboxOrigin }).catch(async (error: unknown) => {
		await servers.close();
		throw error;
	});
	// The server serves the app only once it is told the first port's origin, which a room's socket is taken from and the frame's page names as the one page that may hold it.
	servers.startServing(pagesServer.origin);
	const close = async (): Promise<void> => {
		// The server first, so that the rooms' sockets are told that the devkit goes away through the first port.
		await servers.close();
		await pagesServer.close();
	};
	return { siteOrigin: pagesServer.origin, sandboxOrigin: servers.sandboxOrigin, reloadsWhenEdited: pagesServer.reloadsWhenEdited, close };
};

/** What the devkit says once it has started: where the rooms are kept and served, where the frame is, and what is read again. */
export const devkitStartedInWords = ({
	appDirectory,
	roomsDirectory,
	siteOrigin,
	sandboxOrigin,
	reloadsWhenEdited,
}: {
	readonly appDirectory: string;
	readonly roomsDirectory: string;
	readonly siteOrigin: string;
	readonly sandboxOrigin: string;
	readonly reloadsWhenEdited: boolean;
}): string =>
	[
		`The devkit serves the app in ${appDirectory}, its rooms kept in ${roomsDirectory}:`,
		`  ${siteOrigin}/`,
		`The frame is served from ${sandboxOrigin}/. The app is read again on every page load${reloadsWhenEdited ? ", and the devkit's own pages reload when their sources change" : ''}.`,
		'Ctrl+C ends the command.',
	].join('\n');
