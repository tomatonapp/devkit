/** The devkit's server alone, without Vite in front: the `/api/` addresses and the sandbox, on free ports of this computer, serving Pick Up's app, asked over HTTP directly, and a room's socket opened while a scene is performed. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { guess, take, wholeAppOf } from '@tomatonapp/tomaton-app/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_TIME_LIMITS } from '../../start_devkit.ts';
import { writeLanes } from '../../test/async_apps.ts';
import { ownNumberAtOnce } from '../../test/changed_apps.ts';
import { takeGoingRound } from '../../test/going_round.ts';
import { rootSeedsFrom } from '../../test/root_seeds.ts';
import { APP_ID, scriptHashOf, writePickUp, writeWholeApp } from '../../test/test_app.ts';
import { roomsFolderOf } from '../proxy/proxy.ts';
import { openSocketAt, until } from '../proxy/test/socket_server.ts';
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
		for (const path of ['/metadata/images/none.png', '/metadata/images/Table.png', '/metadata/images/%2e%2e%2fgame-icon.png', '/metadata/app-icon.png', '/metadata/en/description.md', '/manifest.json', '/schema/main.json']) {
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
	const goingRound = writeWholeApp({ name: 'servers-going-round', files: wholeAppOf(takeGoingRound()) });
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
		const opened = await post({ path: '/api/rooms', body: { actors, rootSeeds: rootSeedsFrom({ seed: 1, actorCount: 3 }) } });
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

describe('what a viewer is sent', () => {
	const ownNumberApp = writeWholeApp({ name: 'servers-own-number', files: wholeAppOf(ownNumberAtOnce()) });
	let shown: RunningServers;
	beforeAll(async () => {
		shown = await startServers({
			appDirectory: ownNumberApp.appDirectory,
			rooms: roomsFolderOf({ artifactDirectory: ownNumberApp.artifactDirectory, appId: APP_ID }),
			sandboxPort: 0,
			timeLimits: DEFAULT_TIME_LIMITS,
		});
		shown.startServing(SITE_ORIGIN);
	});
	afterAll(async () => {
		await shown.close();
		ownNumberApp.remove();
	});

	/** A live session as an address or a socket sends it. */
	type Sent = { readonly views: ReadonlyArray<{ readonly views: ReadonlyArray<{ readonly myNumber: number; readonly numbers: ReadonlyArray<number> }> }>; readonly info?: { readonly myNumber: number }; readonly submittedAction?: unknown; readonly result?: unknown };

	/** The server's response to `body` sent to `path`, as JSON, and undefined when it is empty. */
	const post = async ({ path, body }: { readonly path: string; readonly body: unknown }) => {
		const response = await fetch(`${shown.apiOrigin}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
		const text = await response.text();
		return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
	};

	/** What `viewer`'s socket of the room is sent until the room closes it, and what resolves once its first message has come. */
	const openSocket = ({ roomId, viewer }: { readonly roomId: string; readonly viewer: number }) => {
		const sent: Array<Sent> = [];
		const socket = new WebSocket(`${shown.apiOrigin.replace('http', 'ws')}/api/rooms/${roomId}/socket?actor=${viewer}`, { headers: { Origin: SITE_ORIGIN } } as unknown as Array<string>);
		const opened = new Promise<void>((resolveOpened) => {
			socket.onmessage = (message) => {
				sent.push(JSON.parse(String(message.data)));
				resolveOpened();
			};
		});
		const closed = new Promise<void>((resolveClosed) => {
			socket.onclose = () => resolveClosed();
		});
		return { sent, opened, closed };
	};

	/** Every number shown in the views and the info of `sent`, each once. */
	const numbersIn = (sent: ReadonlyArray<Sent>): ReadonlyArray<number> => [
		...new Set(sent.flatMap(({ views, info }) => [...views.flatMap((entry) => entry.views.map(({ myNumber }) => myNumber)), ...(info === undefined ? [] : [info.myNumber])])),
	];

	/** Every number the revealed views among `sent` show as someone's, in actor order; an empty list for views of anyone else. */
	const revealedIn = (sent: ReadonlyArray<Sent>) => sent.flatMap(({ views }) => views.flatMap((entry) => entry.views.flatMap(({ numbers }) => numbers)));

	it('is never the revealed views while the session goes on, which its address and its socket refuse, and is every number of them once it is over', async () => {
		const { roomId } = (await post({ path: '/api/rooms', body: { actors: [{ type: 'person' }, { type: 'person' }], rootSeeds: rootSeedsFrom({ seed: 1, actorCount: 2 }) } })).body;
		const sockets = [0, 1, -1].map((viewer) => openSocket({ roomId, viewer }));
		await Promise.all(sockets.map(({ opened }) => opened));
		const viewOf = (viewer: number) => fetch(`${shown.apiOrigin}/api/rooms/${roomId}/view?actor=${viewer}`);
		const refusedSocket = openSocket({ roomId, viewer: -2 });
		await refusedSocket.closed;
		expect([(await viewOf(-2)).status, refusedSocket.sent]).toEqual([400, []]);
		for (const actorIndex of [0, 1]) {
			await post({ path: `/api/rooms/${roomId}/actions`, body: { actorIndex, scene: 1, action: guess(101) } });
		}
		await Promise.all(sockets.map(({ closed }) => closed));
		expect(sockets.map(({ sent }) => revealedIn(sent))).toEqual([[], [], []]);

		const revealedSocket = openSocket({ roomId, viewer: -2 });
		await revealedSocket.closed;
		const dealt = sockets.slice(0, 2).flatMap(({ sent }) => numbersIn(sent));
		expect(revealedIn(revealedSocket.sent)).toEqual([...dealt, ...dealt, ...dealt]);
		expect(revealedIn([await (await viewOf(-2)).json()])).toEqual([...dealt, ...dealt, ...dealt]);
	});

	it("is theirs alone, on the socket and at the view's address: an actor's page never gets another's views, info or action, and the audience's gets the audience's views, no info and no action", async () => {
		const persons = [{ type: 'person' }, { type: 'person' }, { type: 'person' }];
		const { roomId } = (await post({ path: '/api/rooms', body: { actors: persons, rootSeeds: rootSeedsFrom({ seed: 1, actorCount: 3 }) } })).body;
		const viewers = [0, 1, 2, -1];
		const sockets = viewers.map((viewer) => openSocket({ roomId, viewer }));
		await Promise.all(sockets.map(({ opened }) => opened));
		// Each guess is told apart from every other, and from every number dealt.
		for (const actorIndex of [0, 1, 2]) {
			expect((await post({ path: `/api/rooms/${roomId}/actions`, body: { actorIndex, scene: 1, action: guess(101 + actorIndex) } })).status).toBe(204);
		}
		await Promise.all(sockets.map(({ closed }) => closed));

		const numbers = sockets.map(({ sent }) => numbersIn(sent));
		expect(numbers.map((shownNumbers) => shownNumbers.length)).toEqual([1, 1, 1, 1]);
		expect([numbers.slice(0, 3).flat().sort(), numbers[3]]).toEqual([[1, 2, 3], [0]]);
		const guessesIn = (text: string) => [101, 102, 103].filter((number) => text.includes(String(number)));
		// The last to send is told of no submitted action: the scene was performed with it.
		expect(sockets.map(({ sent }) => guessesIn(JSON.stringify(sent)))).toEqual([[101], [102], [], []]);
		expect(sockets[3]?.sent.some((message) => 'info' in message || 'submittedAction' in message)).toBe(false);
		expect(sockets.map(({ sent }) => 'result' in (sent.at(-1) ?? {}))).toEqual([true, true, true, true]);

		const views: ReadonlyArray<Sent> = await Promise.all(viewers.map(async (viewer) => (await fetch(`${shown.apiOrigin}/api/rooms/${roomId}/view?actor=${viewer}`)).json()));
		expect(views.map((view) => numbersIn([view]))).toEqual(numbers);
	});
});

describe('an async room', () => {
	const lanesApp = writeLanes({ name: 'servers-async' });
	afterAll(lanesApp.remove);
	/** The devkit's servers for Lanes, serving. */
	const startLanes = async (): Promise<RunningServers> => {
		const started = await startServers({ appDirectory: lanesApp.appDirectory, rooms: roomsFolderOf({ artifactDirectory: lanesApp.artifactDirectory, appId: APP_ID }), sandboxPort: 0, timeLimits: DEFAULT_TIME_LIMITS });
		started.startServing(SITE_ORIGIN);
		return started;
	};
	const socketOf = ({ running, roomId, viewer }: { readonly running: RunningServers; readonly roomId: string; readonly viewer: number }) =>
		openSocketAt({ address: `${running.apiOrigin.replace('http', 'ws')}/api/rooms/${roomId}/socket?actor=${viewer}`, origin: SITE_ORIGIN });

	it('counts down, takes a person\'s action from their socket and shows it to the others, and goes on once the devkit is started again', async () => {
		const running = await startLanes();
		const response = await fetch(`${running.apiOrigin}/api/rooms`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ actors: [{ type: 'person' }, { type: 'person' }], sessionSeconds: 10 }),
		});
		const { roomId } = (await response.json()) as { readonly roomId: string };
		const [ann, bo, audience] = await Promise.all([0, 1, -1].map((viewer) => socketOf({ running, roomId, viewer })));
		if (ann === undefined || bo === undefined || audience === undefined) {
			throw new Error('a socket is missing');
		}
		expect([ann.messages[0], Number(ann.messages[0]?.['millisecondsUntilStart']) > 4_000]).toEqual([expect.objectContaining({ type: 'asyncSession', actorIndex: 0, elapsedMilliseconds: 0, sessionMilliseconds: 10_000 }), true]);

		// The countdown is as long as `until` waits at most.
		await until(() => ann.messages.length > 1);
		await until(() => ann.messages.length > 1);
		expect(ann.messages[1]).toMatchObject({ type: 'asyncSession', millisecondsUntilStart: 0 });
		ann.socket.send(JSON.stringify({ type: 'action', action: { step: 1 } }));
		await until(() => audience.messages.some(({ type }) => type === 'asyncView'));
		expect(audience.messages.at(-1)).toMatchObject({ type: 'asyncView', view: { place: 1 } });
		expect(ann.messages.at(-1)).toMatchObject({ type: 'asyncView', view: { place: 1 } });
		expect(bo.messages.map(({ type }) => type)).toEqual(['asyncSession', 'asyncSession']);
		// Long enough for a second of the session to be kept.
		await new Promise((resolveWait) => setTimeout(resolveWait, 1_500));
		await running.close();
		await until(() => ann.closedWith !== undefined);

		const again = await startLanes();
		const resumed = await socketOf({ running: again, roomId, viewer: 0 });
		const seconds = await fetch(`${again.apiOrigin}/api/rooms/${roomId}/seconds?actor=0`);
		expect([seconds.status, await seconds.json()]).toEqual([409, { message: 'the session is not over' }]);
		await again.close();
		expect(resumed.messages[0]).toMatchObject({ type: 'asyncSession', millisecondsUntilStart: 0, view: { place: 1 } });
		expect(Number(resumed.messages[0]?.['elapsedMilliseconds'])).toBeGreaterThanOrEqual(990);
	}, 30_000);
});
