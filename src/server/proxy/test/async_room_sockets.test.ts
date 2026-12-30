/** The sockets of an async room, on a server of the test's own: what each viewer is told, and the actions taken from what a page sends. */
import type { AsyncSession } from '@tomatonapp/session-controller/async-room-messages';
import { AUDIENCE, type TomatonAction } from '@tomatonapp/session-service';
import { Effect } from 'effect';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AsyncRoomSockets, type TakenAsyncSocketRequest } from '../async_room_sockets.ts';
import { CLOSED_AS_OVER, CLOSED_AS_UNREADABLE } from '../socket_upgrade.ts';
import { type OpenedSocket, openSocketAt, type SocketServer, startSocketServer, until } from './socket_server.ts';

const sessionOf = ({ actorIndex, ...changes }: Pick<AsyncSession, 'actorIndex'> & Partial<AsyncSession>): AsyncSession => ({
	actorIndex,
	sessionMilliseconds: 10_000,
	elapsedMilliseconds: 0,
	millisecondsUntilStart: 5_000,
	view: `view of ${actorIndex}`,
	...changes,
});

let sockets: AsyncRoomSockets;
let server: SocketServer;
/** How the session stands, whoever's socket is opened; `undefined` for a room that cannot be read. */
let standing: Partial<AsyncSession> | undefined;
/** Each action the room was given, with whose socket sent it. */
let taken: Array<{ readonly actorIndex: number; readonly action: TomatonAction }>;

const requestFor = (actorIndex: number): TakenAsyncSocketRequest => ({
	type: 'takenAsync',
	roomId: 'r',
	actorIndex,
	readSession: Effect.sync(() => (standing === undefined ? { message: 'the room cannot be read' } : { value: sessionOf({ actorIndex, ...standing }) })),
	inRoomLine: (effect) => effect,
	takeAction: (action) =>
		Effect.sync(() => {
			taken.push({ actorIndex, action });
		}),
});

beforeEach(async () => {
	standing = {};
	taken = [];
	sockets = new AsyncRoomSockets();
	server = await startSocketServer((query) => sockets.respondToSocketRequest(requestFor(Number(query.get('actor')))));
});
afterEach(() => server.close());

const open = (actorIndex: number): Promise<OpenedSocket> => openSocketAt({ address: `ws://localhost:${server.port}/?actor=${actorIndex}` });

describe('AsyncRoomSockets', () => {
	it('tells a socket how the session stands for its viewer when it opens, and holds it among its room\'s', async () => {
		const [actor, audience] = await Promise.all([open(0), open(AUDIENCE)]);
		expect([actor.messages, audience.messages]).toEqual([0, AUDIENCE].map((actorIndex) => [{ type: 'asyncSession', ...sessionOf({ actorIndex }) }]));
		expect([[...sockets.viewersOf('r')].sort(), sockets.viewersOf('another room')]).toEqual([[AUDIENCE, 0], []]);
	});

	it("tells each socket its viewer's view alone, and nothing to one whose view did not change", async () => {
		const [first, second, again] = await Promise.all([open(0), open(1), open(0)]);
		sockets.tellViews({ roomId: 'r', tickReport: { elapsedMilliseconds: 30, changedViews: [{ viewer: 0, view: { place: 1 } }], isOver: false } });
		sockets.tellViews({ roomId: 'r', tickReport: { elapsedMilliseconds: 60, changedViews: [{ viewer: 1, view: { place: 2 } }], isOver: false } });
		await until(() => second.messages.length === 2 && first.messages.length === 2 && again.messages.length === 2);
		expect([first, second, again].map(({ messages }) => messages.slice(1))).toEqual([
			[{ type: 'asyncView', elapsedMilliseconds: 30, view: { place: 1 } }],
			[{ type: 'asyncView', elapsedMilliseconds: 60, view: { place: 2 } }],
			[{ type: 'asyncView', elapsedMilliseconds: 30, view: { place: 1 } }],
		]);
	});

	it.each([
		['its result', { result: [1, 2] }],
		['its failure', { failed: { elapsedMilliseconds: 90 } }],
	])('closes a socket that was told a session with %s, whether it opened before or after the end', async (_label, ending) => {
		const before = await open(0);
		sockets.tellSessions({ roomId: 'r', asyncSessions: [sessionOf({ actorIndex: 0, ...ending })] });
		await until(() => before.closedWith !== undefined);
		standing = ending;
		const after = await open(0);
		await until(() => after.closedWith !== undefined);
		expect([before, after].map(({ messages, closedWith }) => [messages.at(-1), closedWith])).toEqual([before, after].map(() => [{ type: 'asyncSession', ...sessionOf({ actorIndex: 0, ...ending }) }, CLOSED_AS_OVER]));
		await until(() => sockets.viewersOf('r').length === 0);
		expect(sockets.viewersOf('r')).toEqual([]);
	});

	it('gives the room each action a socket sends, with whose it is, in order, and passes over what is no action', async () => {
		const { socket } = await open(1);
		for (const sent of ['{"type":"action","action":{"step":1}}', 'not JSON', '{"type":"ready"}', '{"type":"action"}', '{"type":"action","action":{"step":0}}']) {
			socket.send(sent);
		}
		await until(() => taken.length === 2);
		expect(taken).toEqual([{ actorIndex: 1, action: { step: 1 } }, { actorIndex: 1, action: { step: 0 } }]);
	});

	it('holds a socket no longer once its page closes it', async () => {
		const { socket } = await open(0);
		socket.close();
		await until(() => sockets.viewersOf('r').length === 0);
		expect(sockets.viewersOf('r')).toEqual([]);
	});

	it('closes a socket of a room that cannot be read, telling it nothing', async () => {
		standing = undefined;
		const opened = await open(0);
		expect([opened.messages, opened.closedWith]).toEqual([[], CLOSED_AS_UNREADABLE]);
	});
});
