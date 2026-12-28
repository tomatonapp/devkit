/** The devkit's server alone, without Vite in front: the `/api/` addresses and the sandbox, on free ports of this computer, serving Pick Up's app, asked over HTTP directly, and a room's socket opened while a scene is performed. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rootSeedsOf, seedsOf } from '@tomatonapp/tomaton-v1';
import { take } from '@tomatonapp/tomaton-v1/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_TIME_LIMITS } from '../../start_devkit.ts';
import { takeGoingRound } from '../../test/going_round.ts';
import { APP_ID, scriptHashOf, writePickUp } from '../../test/test_app.ts';
import { schemaDirectoryOf } from '../served_app.ts';
import { roomsFolderOf } from '../proxy/proxy.ts';
import { type RunningServers, startServers } from '../server.ts';

/** The origin the first port would have: the server is told it, and does not listen there. */
const SITE_ORIGIN = 'http://localhost:5999';

const pickUpApp = writePickUp('servers');
const rooms = roomsFolderOf({ artifactDirectory: pickUpApp.artifactDirectory, appId: APP_ID });
let servers: RunningServers;

beforeAll(async () => {
	servers = await startServers({ appDirectory: pickUpApp.appDirectory, rooms, sandboxPort: 0, timeLimits: DEFAULT_TIME_LIMITS });
});
afterAll(async () => {
	await servers.close();
	pickUpApp.remove();
});

/** What `origin` responds with at `path`: the status, the headers and the text. */
const ask = async ({ origin, path }: { readonly origin: string; readonly path: string }) => {
	const response = await fetch(`${origin}${path}`);
	return { status: response.status, headers: response.headers, text: await response.text() };
};

describe('startServers', () => {
	it('listens with the /api/ addresses and the sandbox on two ports of this computer', () => {
		expect([new URL(servers.apiOrigin).hostname, new URL(servers.sandboxOrigin).hostname]).toEqual(['localhost', 'localhost']);
		expect(servers.apiOrigin).not.toBe(servers.sandboxOrigin);
	});

	it('responds with 503 on both ports until it is told the first port\'s origin, then serves the app', async () => {
		const starting = await ask({ origin: servers.apiOrigin, path: '/api/rooms' });
		expect([starting.status, starting.headers.get('retry-after'), starting.text]).toEqual([503, '1', 'The devkit is starting.']);
		expect((await ask({ origin: servers.sandboxOrigin, path: '/' })).status).toBe(503);

		servers.startServing(SITE_ORIGIN);
		const list = await ask({ origin: servers.apiOrigin, path: '/api/rooms' });
		expect([list.status, JSON.parse(list.text)]).toEqual([200, expect.objectContaining({ appId: APP_ID, rooms: [] })]);
		const frame = await ask({ origin: servers.sandboxOrigin, path: '/' });
		const csp = frame.headers.get('content-security-policy') ?? '';
		expect([frame.status, csp.includes(`; script-src 'sha256-${scriptHashOf(frame.text)}'; `), csp.endsWith(`; frame-ancestors ${SITE_ORIGIN}`)]).toEqual([200, true, true]);
	});

	it('responds with 404 Not found on each port at an address none of its routes names', async () => {
		servers.startServing(SITE_ORIGIN);
		for (const [origin, path] of [
			[servers.apiOrigin, '/api/nothing'],
			[servers.apiOrigin, '/'],
			[servers.sandboxOrigin, '/api/rooms'],
			[servers.sandboxOrigin, '/frame'],
		] as const) {
			const { status, text } = await ask({ origin, path });
			expect([status, text], `${origin}${path}`).toEqual([404, 'Not found']);
		}
	});

	it("responds with a picture of the app's description on the sandbox's port, at its path in the app, and nothing else of the app", async () => {
		servers.startServing(SITE_ORIGIN);
		const response = await fetch(`${servers.sandboxOrigin}/metadata/images/table.png`);
		expect([response.status, response.headers.get('content-type'), response.headers.get('content-security-policy')]).toEqual([200, 'image/png', "default-src 'none'; sandbox"]);
		expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array(readFileSync(join(pickUpApp.appDirectory, 'metadata', 'images', 'table.png'))));
		for (const path of ['/metadata/images/none.png', '/metadata/images/Table.png', '/metadata/images/%2e%2e%2fgame-icon.png', '/metadata/app-icon.png', '/metadata/en/description.md', '/manifest.json', '/schema/tomaton.json']) {
			const { status, text } = await ask({ origin: servers.sandboxOrigin, path });
			expect([status, text], path).toEqual([404, 'Not found']);
		}
		expect((await ask({ origin: servers.apiOrigin, path: '/metadata/images/table.png' })).status).toBe(404);
	});

	it('fails when the sandbox\'s port cannot be had', async () => {
		const port = Number(new URL(servers.sandboxOrigin).port);
		await expect(startServers({ appDirectory: pickUpApp.appDirectory, rooms, sandboxPort: port, timeLimits: DEFAULT_TIME_LIMITS })).rejects.toThrow();
	});
});

describe('RunningServers.close', () => {
	it('stops both servers', async () => {
		const closing = await startServers({ appDirectory: pickUpApp.appDirectory, rooms, sandboxPort: 0, timeLimits: DEFAULT_TIME_LIMITS });
		await closing.close();
		await expect(fetch(`${closing.apiOrigin}/api/rooms`)).rejects.toThrow();
		await expect(fetch(`${closing.sandboxOrigin}/`)).rejects.toThrow();
	});
});

describe("a room's socket opened while a scene is performed", () => {
	const goingRound = writePickUp('servers-going-round');
	writeFileSync(join(schemaDirectoryOf(goingRound.appDirectory), 'tomaton.json'), JSON.stringify(takeGoingRound()));
	let held: RunningServers;
	beforeAll(async () => {
		held = await startServers({
			appDirectory: goingRound.appDirectory,
			rooms: roomsFolderOf({ artifactDirectory: goingRound.artifactDirectory, appId: APP_ID }),
			sandboxPort: 0,
			timeLimits: { millisecondsForScene: 400, millisecondsForAgentQuestion: DEFAULT_TIME_LIMITS.millisecondsForAgentQuestion },
		});
		held.startServing(SITE_ORIGIN);
	});
	afterAll(async () => {
		await held.close();
		goingRound.remove();
	});

	/** The server's response to `body` sent to `path`, as a page sends it. */
	const post = async ({ path, body }: { readonly path: string; readonly body: unknown }) => {
		const response = await fetch(`${held.apiOrigin}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
		return { status: response.status, text: await response.text() };
	};

	it('waits in the room\'s line and has the scene once, in the whole session it is sent first: a scene that took too long ends the session, and the socket is closed', async () => {
		const actors = [{ type: 'person' }, { type: 'agent', id: '0' }, { type: 'agent', id: '1' }];
		const opened = await post({ path: '/api/rooms', body: { actors, rootSeeds: rootSeedsOf(seedsOf({ seed: 1, actorCount: 3 })) } });
		const { roomId } = JSON.parse(opened.text) as { readonly roomId: string };

		// The person's take makes the scene that goes round ready; the socket is opened while it is performed.
		const taken = post({ path: `/api/rooms/${roomId}/actions`, body: { actorIndex: 0, scene: 1, action: take(1) } });
		await new Promise((resolveWait) => setTimeout(resolveWait, 100));
		const messages: Array<Record<string, unknown>> = [];
		const closed = new Promise<void>((resolveClosed) => {
			const socket = new WebSocket(`${held.apiOrigin.replace('http', 'ws')}/api/rooms/${roomId}/socket?actor=0`, { headers: { Origin: SITE_ORIGIN } } as unknown as Array<string>);
			socket.onmessage = (message) => {
				messages.push(JSON.parse(String(message.data)) as Record<string, unknown>);
			};
			socket.onclose = () => resolveClosed();
		});
		const response = await taken;
		await closed;
		expect([response.status, JSON.parse(response.text)]).toEqual([409, { message: 'the tomaton failed: the scene took more than 0.4 seconds' }]);
		expect([messages.length, messages[0]?.failed]).toEqual([1, { scene: 1 }]);
	});
});
