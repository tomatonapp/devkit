/** A request for a room's socket: refused in words, told that it has to ask for a WebSocket, or served. */
import { Effect } from 'effect';
import * as Socket from 'effect/socket/Socket';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLOSED_AS_OVER, respondWithSocket } from '../socket_upgrade.ts';
import { openSocketAt, type SocketServer, startSocketServer } from './socket_server.ts';

let server: SocketServer;
beforeAll(async () => {
	// `?refuse` is refused, and anything else is a socket that is told `word` and closed.
	server = await startSocketServer((query) =>
		respondWithSocket({
			request: query.has('refuse') ? { type: 'refused', status: 404, message: 'there is no such room' } : { type: 'taken', word: query.get('word') },
			serve: ({ socket, request }) =>
				Effect.gen(function* () {
					yield* Socket.readerString(socket);
					const writer = yield* socket.writer;
					yield* writer.write(JSON.stringify({ word: request.word }));
					yield* writer.write(new Socket.CloseEvent(CLOSED_AS_OVER, 'over'));
				}).pipe(Effect.scoped, Effect.ignore),
		}),
	);
});
afterAll(() => server.close());

/** What the server responds with to a request that asks for no WebSocket. */
const ask = async (query: string) => {
	const response = await fetch(`http://localhost:${server.port}/?${query}`);
	return [response.status, await response.text()];
};

describe('respondWithSocket', () => {
	it('refuses with the status and the words of a refusal, and asks for a WebSocket where none was asked for', async () => {
		expect([await ask('refuse'), await ask('word=a')]).toEqual([
			[404, 'there is no such room'],
			[426, "a room's socket is opened as a WebSocket"],
		]);
	});

	it('serves a socket that is taken with what was read of its request', async () => {
		const opened = await openSocketAt({ address: `ws://localhost:${server.port}/?word=hello` });
		expect(opened.messages).toEqual([{ word: 'hello' }]);
	});
});
