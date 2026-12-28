/**
 * The devkit as it runs: both ports, on free ones of this computer, serving
 * Pick Up's app, served over HTTP as a browser asks, and a room's
 * socket opened with Node's own `WebSocket` as a page opens one, the
 * `/api/` addresses and the socket each reached through Vite on the first
 * port; and what it says once started.
 */
import { writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { rootSeedsOf, seedsOf } from '@tomatonapp/tomaton-v1';
import { letAnyoneSend, pickUp, take } from '@tomatonapp/tomaton-v1/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schemaDirectoryOf } from '../server/served_app.ts';
import { DEFAULT_TIME_LIMITS, devkitStartedInWords, type RunningDevkit, startDevkit } from '../start_devkit.ts';
import { ECHOING_FRONTEND, APP_ID, scriptHashOf, writePickUp } from './test_app.ts';

const pickUpApp = writePickUp('server');
// Pick Up with everyone active at once, so that one person's action makes no scene ready, and two people send for one scene.
const everyoneActive = pickUp();
letAnyoneSend(everyoneActive);
writeFileSync(join(schemaDirectoryOf(pickUpApp.appDirectory), 'tomaton.json'), JSON.stringify(everyoneActive));
let devkit: RunningDevkit;

beforeAll(async () => {
	devkit = await startDevkit({ appDirectory: pickUpApp.appDirectory, appId: APP_ID, artifactDirectory: pickUpApp.artifactDirectory, port: 0, sandboxPort: 0, timeLimits: DEFAULT_TIME_LIMITS });
}, 60_000);
afterAll(async () => {
	await devkit.close();
	pickUpApp.remove();
});

/** What the site's port responds with at `path`: the status, the headers and the text. */
const ask = async ({ path, request, origin }: { readonly path: string; readonly request?: RequestInit; readonly origin?: string }) => {
	const response = await fetch(`${origin ?? devkit.siteOrigin}${path}`, request);
	return { status: response.status, headers: response.headers, text: await response.text() };
};

/** Asks a JSON address, sending `body` as JSON. */
const post = ({ path, body }: { readonly path: string; readonly body: unknown }) => ask({ path, request: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } });

/** Whether `text` is the devkit's page, `index.html` as Vite serves it: the pages, which show the page its address names. */
const isIndexHtml = (text: string): boolean => text.includes('<div id="pages"></div>') && text.includes('<script type="module" src="/main.tsx"></script>');

const ACTORS = [{ type: 'person' }, { type: 'agent', id: '0' }, { type: 'person' }];

describe('the devkit', () => {
	it('serves its page at / under a policy whose frame may hold the sandbox alone, and lists no room at first in the room list\'s data', async () => {
		const { status, headers, text } = await ask({ path: '/' });
		expect([status, isIndexHtml(text)]).toEqual([200, true]);
		expect(headers.get('content-security-policy')).toContain(`frame-src ${devkit.sandboxOrigin};`);
		const data = await ask({ path: '/api/rooms' });
		expect(data.status).toBe(200);
		expect(JSON.parse(data.text)).toMatchObject({ appId: APP_ID, app: { title: 'Pick Up', minActors: 2, maxActors: 4 }, rooms: [] });
	});

	it('serves the same page at a room\'s address, with the pages from their sources, under a policy that runs no script written into a page', async () => {
		const { headers, text } = await ask({ path: '/pick-up/room/anything' });
		expect(isIndexHtml(text)).toBe(true);
		const main = await ask({ path: '/main.tsx' });
		expect([main.status, main.headers.get('content-type')]).toEqual([200, 'text/javascript']);
		expect(headers.get('content-security-policy')).toContain("script-src 'self';");
		expect(headers.get('content-security-policy')).toContain("connect-src 'self';");
	});

	it('refuses to open a room from a request that does not say it sends JSON', async () => {
		const { status } = await ask({ path: '/api/rooms', request: { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ actors: ACTORS }) } });
		expect(status).toBe(415);
	});

	it('opens a room, shows it, and sends an action in it', async () => {
		const opened = await post({ path: '/api/rooms', body: { actors: ACTORS, rootSeeds: rootSeedsOf(seedsOf({ seed: 1, actorCount: ACTORS.length })) } });
		expect(opened.status).toBe(201);
		const { roomId } = JSON.parse(opened.text) as { readonly roomId: string };

		const page = await ask({ path: `/pick-up/room/${roomId}` });
		expect([page.status, isIndexHtml(page.text)]).toEqual([200, true]);
		const pageData = await ask({ path: `/api/rooms/${roomId}` });
		expect(pageData.status).toBe(200);
		expect(JSON.parse(pageData.text)).toMatchObject({
			roomId,
			appId: APP_ID,
			frameAddress: `${devkit.sandboxOrigin}/`,
			picturesAddress: `${devkit.sandboxOrigin}/metadata/images/`,
			names: ['Actor 1', 'Takes the most', 'Actor 3'],
			personIndices: [0, 2],
		});

		const view = await ask({ path: `/api/rooms/${roomId}/view?actor=0` });
		const liveSession = JSON.parse(view.text) as { readonly scene: number; readonly isActive: boolean };
		expect(liveSession.isActive).toBe(true);

		const sent = await post({ path: `/api/rooms/${roomId}/actions`, body: { actorIndex: 0, scene: liveSession.scene, action: take(1) } });
		expect([sent.status, sent.text]).toEqual([204, '']);

		const after = JSON.parse((await ask({ path: `/api/rooms/${roomId}/view?actor=0` })).text) as { readonly submittedAction: unknown; readonly awaitedActors: ReadonlyArray<number> };
		expect([after.submittedAction, after.awaitedActors]).toEqual([take(1), [2]]);

		const list = JSON.parse((await ask({ path: '/api/rooms' })).text) as { readonly rooms: ReadonlyArray<{ readonly roomId: string; readonly actors: ReadonlyArray<{ readonly name: string }> }> };
		expect(list.rooms.find((room) => room.roomId === roomId)?.actors.map(({ name }) => name)).toEqual(['Actor 1', 'Takes the most', 'Actor 3']);
	});

	it("responds with 404 and why to the data of a room id of no room, and of what is not a room id; another app's room, and any other address, is the pages' to say", async () => {
		const noRoom = await ask({ path: '/api/rooms/017f22e2-79b0-7cc3-98c4-dc0c0c07398f' });
		expect([noRoom.status, (JSON.parse(noRoom.text) as { readonly message: string }).message]).toEqual([404, expect.stringContaining('017f22e2-79b0-7cc3-98c4-dc0c0c07398f')]);
		expect((await ask({ path: '/api/rooms/..%2F..%2Fetc' })).status).toBe(404);
		const opened = JSON.parse((await post({ path: '/api/rooms', body: { actors: ACTORS } })).text) as { readonly roomId: string };
		expect(isIndexHtml((await ask({ path: `/another-app/room/${opened.roomId}` })).text)).toBe(true);
		expect((JSON.parse((await ask({ path: `/api/rooms/${opened.roomId}` })).text) as { readonly appId: string }).appId).toBe(APP_ID);
		expect(isIndexHtml((await ask({ path: `/rooms/${opened.roomId}` })).text)).toBe(true);
		expect((await ask({ path: '/api/rooms/not-a-room/view?actor=0' })).status).toBe(404);
		expect([(await ask({ path: '/api/nothing' })).status, (await ask({ path: '/api/nothing' })).text]).toEqual([404, 'Not found']);
	});

	it('refuses to start with an app id that is not the name of a folder', async () => {
		await expect(startDevkit({ appDirectory: pickUpApp.appDirectory, appId: '../elsewhere', artifactDirectory: pickUpApp.artifactDirectory, port: 0, sandboxPort: 0, timeLimits: DEFAULT_TIME_LIMITS })).rejects.toThrow('is not an app id');
	});

	it('refuses to start on a port in use, having stopped what it started', async () => {
		const port = Number(new URL(devkit.siteOrigin).port);
		await expect(startDevkit({ appDirectory: pickUpApp.appDirectory, appId: APP_ID, artifactDirectory: pickUpApp.artifactDirectory, port, sandboxPort: 0, timeLimits: DEFAULT_TIME_LIMITS })).rejects.toThrow(`Port ${port} is already in use`);
	});

	it("serves the frame's page from the sandbox's port, under a policy that names the page's script, which only the devkit's pages may hold", async () => {
		const frame = await ask({ path: '/', origin: devkit.sandboxOrigin });
		expect(frame.status).toBe(200);
		const csp = frame.headers.get('content-security-policy') ?? '';
		expect([csp.includes(`; script-src 'sha256-${scriptHashOf(frame.text)}'; `), csp.endsWith(`; frame-ancestors ${devkit.siteOrigin}`)]).toEqual([true, true]);
		expect(frame.text).toContain(ECHOING_FRONTEND);
		expect((await ask({ path: '/rooms', origin: devkit.sandboxOrigin })).status).toBe(404);
	});
});

/** A socket the test opened, as a page opens one: every message it was told, as JSON, and how it closed, once it did. */
type TestSocket = { readonly socket: WebSocket; readonly messages: Array<Record<string, unknown>>; closed: boolean };

/** Opens the socket of `roomId` for `actorIndex`, from the devkit's own pages, and gives it once its first message arrived. Node's `WebSocket` takes the headers to send, which a browser's sets itself. */
const openSocket = ({ roomId, actorIndex }: { readonly roomId: string; readonly actorIndex: number }): Promise<TestSocket> =>
	new Promise((resolveOpened, rejectOpened) => {
		const address = `${devkit.siteOrigin.replace('http', 'ws')}/api/rooms/${roomId}/socket?actor=${actorIndex}`;
		const socket = new WebSocket(address, { headers: { Origin: devkit.siteOrigin } } as unknown as Array<string>);
		const opened: TestSocket = { socket, messages: [], closed: false };
		socket.onmessage = (message) => {
			opened.messages.push(JSON.parse(String(message.data)) as Record<string, unknown>);
			resolveOpened(opened);
		};
		socket.onclose = () => {
			opened.closed = true;
		};
		socket.onerror = () => rejectOpened(new Error(`the socket of actor ${actorIndex} was not taken`));
	});

/** Waits until `isDone` holds, a little at a time, or a second has gone. */
const until = async (isDone: () => boolean): Promise<void> => {
	for (let tries = 0; tries < 200 && !isDone(); tries++) {
		await new Promise((resolveWait) => setTimeout(resolveWait, 5));
	}
};

/** The status the site's port responds with to a request to be upgraded to the socket at `path`, from `origin` (the devkit's own pages unless given). */
const statusOfSocketRequest = ({ path, origin }: { readonly path: string; readonly origin?: string }): Promise<number> =>
	new Promise((resolveStatus, rejectStatus) => {
		const asked = httpRequest(`${devkit.siteOrigin}${path}`, {
			headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', Origin: origin ?? devkit.siteOrigin },
		});
		asked.on('response', (response) => resolveStatus(response.statusCode ?? 0));
		asked.on('upgrade', (_response, socket) => {
			socket.destroy();
			resolveStatus(101);
		});
		asked.on('error', rejectStatus);
		asked.end();
	});

/** Opens a room of Pick Up with `actors` and the root seeds of seed 1, and gives its room id. */
const openedRoomOf = async (actors: ReadonlyArray<unknown>): Promise<string> =>
	(JSON.parse((await post({ path: '/api/rooms', body: { actors, rootSeeds: rootSeedsOf(seedsOf({ seed: 1, actorCount: actors.length })) } })).text) as { readonly roomId: string }).roomId;

describe("a room's socket", () => {
	it('is sent the whole session first, and with two people, one\'s action, taken with an empty response, reaches both sockets without either asking', async () => {
		const roomId = await openedRoomOf(ACTORS);
		const [ann, bo] = await Promise.all([openSocket({ roomId, actorIndex: 0 }), openSocket({ roomId, actorIndex: 2 })]);
		expect([ann.messages[0]?.type, ann.messages[0]?.actorIndex, (ann.messages[0]?.views as ReadonlyArray<unknown>).length, bo.messages[0]?.actorIndex]).toEqual(['liveSession', 0, 1, 2]);

		const sent = await post({ path: `/api/rooms/${roomId}/actions`, body: { actorIndex: 0, scene: 1, action: take(1) } });
		expect([sent.status, sent.text]).toEqual([204, '']);
		await until(() => ann.messages.length === 2 && bo.messages.length === 2);
		expect([ann.messages[1]?.views, ann.messages[1]?.submittedAction, ann.messages[1]?.awaitedActors]).toEqual([[], take(1), [2]]);
		expect([bo.messages[1]?.views, 'submittedAction' in (bo.messages[1] ?? {}), bo.messages[1]?.awaitedActors]).toEqual([[], false, [2]]);

		await post({ path: `/api/rooms/${roomId}/actions`, body: { actorIndex: 2, scene: 1, action: take(1) } });
		await until(() => ann.messages.length === 3);
		expect([(ann.messages[2]?.views as ReadonlyArray<unknown>).length > 0, ann.messages[2]?.scene]).toEqual([true, 2]);
		ann.socket.close();
		bo.socket.close();
	});

	it('is told nothing of an action that is not taken, which gets 400 with why', async () => {
		const roomId = await openedRoomOf(ACTORS);
		const ann = await openSocket({ roomId, actorIndex: 0 });
		const refused = await post({ path: `/api/rooms/${roomId}/actions`, body: { actorIndex: 0, scene: 4, action: take(1) } });
		expect([refused.status, JSON.parse(refused.text).message]).toEqual([400, 'refused: this was sent for scene 4, and the session is at scene 1 now']);
		const agent = await post({ path: `/api/rooms/${roomId}/actions`, body: { actorIndex: 1, scene: 1, action: take(1) } });
		expect(agent.status).toBe(400);
		await new Promise((resolveWait) => setTimeout(resolveWait, 50));
		expect(ann.messages).toHaveLength(1);
		ann.socket.close();
	});

	it('changes nothing for what a page sends on it', async () => {
		const roomId = await openedRoomOf(ACTORS);
		const ann = await openSocket({ roomId, actorIndex: 0 });
		ann.socket.send(JSON.stringify({ actorIndex: 0, scene: 1, action: take(1) }));
		await new Promise((resolveWait) => setTimeout(resolveWait, 50));
		const view = JSON.parse((await ask({ path: `/api/rooms/${roomId}/view?actor=0` })).text) as { readonly submittedAction?: unknown };
		expect(['submittedAction' in view, ann.messages.length]).toEqual([false, 1]);
		ann.socket.close();
	});

	it('of a session that is over, is sent the whole session with its result, and closed by the room', async () => {
		const roomId = await openedRoomOf([{ type: 'agent', id: '0' }, { type: 'agent', id: '1' }, { type: 'agent', id: '0' }]);
		const audienceSocket = await openSocket({ roomId, actorIndex: -1 });
		await until(() => audienceSocket.closed);
		expect([audienceSocket.messages.length, Array.isArray(audienceSocket.messages[0]?.result), audienceSocket.closed]).toEqual([1, true, true]);
	});

	it('is taken for a person and for the audience, and not for an agent, no such room, or a page of another origin', async () => {
		const roomId = await openedRoomOf(ACTORS);
		const socketPath = (actorIndex: number) => `/api/rooms/${roomId}/socket?actor=${actorIndex}`;
		expect(await statusOfSocketRequest({ path: socketPath(0) })).toBe(101);
		expect(await statusOfSocketRequest({ path: socketPath(-1) })).toBe(101);
		expect(await statusOfSocketRequest({ path: socketPath(1) })).toBe(400);
		expect(await statusOfSocketRequest({ path: socketPath(3) })).toBe(400);
		expect(await statusOfSocketRequest({ path: '/api/rooms/017f22e2-79b0-7cc3-98c4-dc0c0c07398f/socket?actor=0' })).toBe(404);
		expect(await statusOfSocketRequest({ path: socketPath(0), origin: 'http://elsewhere.test' })).toBe(403);
		expect(await statusOfSocketRequest({ path: '/api/nothing' })).toBe(404);
	});

	it('responds with 426 to a request at its address that does not ask for a WebSocket', async () => {
		const roomId = await openedRoomOf(ACTORS);
		expect((await ask({ path: `/api/rooms/${roomId}/socket?actor=0`, request: { headers: { Origin: devkit.siteOrigin } } })).status).toBe(426);
	});
});

describe('devkitStartedInWords', () => {
	it('says where the pages and the frame are served, and that the pages reload when their sources change', () => {
		const words = devkitStartedInWords({ appDirectory: 'dist', roomsDirectory: 'artifacts/g', siteOrigin: 'http://localhost:5181', sandboxOrigin: 'http://localhost:5182', reloadsWhenEdited: true });
		expect(words).toContain('  http://localhost:5181/\n');
		expect(words).toContain('The frame is served from http://localhost:5182/.');
		expect(words).toContain("the devkit's own pages reload when their sources change.");
	});

	it('says nothing of the pages reloading when they are built', () => {
		const words = devkitStartedInWords({ appDirectory: 'dist', roomsDirectory: 'artifacts/g', siteOrigin: 'http://localhost:5181', sandboxOrigin: 'http://localhost:5182', reloadsWhenEdited: false });
		expect(words).toContain('The frame is served from http://localhost:5182/. The app is read again on every page load.\n');
		expect(words).not.toContain('reload');
	});
});
