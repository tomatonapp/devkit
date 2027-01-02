/** The request the room list's form opens a room with, on an HTTP client made up for the test. */
import { Effect } from 'effect';
import { HttpClient, HttpClientError, type HttpClientRequest, HttpClientResponse } from 'effect/http';
import { describe, expect, it } from 'vitest';
import { rootSeedsTypedOf, sendNewRoomRequest } from '../new_room_request.ts';

const PAGE_ORIGIN = 'http://localhost:5181';
const ACTORS = [{ type: 'person' }, { type: 'agent', id: '0', config: { depth: 2 } }] as const;
const CONFIG = { handSize: 7, answering: true, audience: 'everyone' };

/** The body of `request` as text: a JSON body is kept as bytes. */
const bodyTextOf = (request: HttpClientRequest.HttpClientRequest): string => (request.body._tag === 'Uint8Array' ? new TextDecoder().decode(request.body.body) : '');

/** Asks for a room of a person and agent 0, with the config of the app, with `rootSeeds` and `clock`, on a client that responds to every request with `response` (or cannot reach the server, for `unreachable`); gives what came of it and the requests the client was given. */
const askWith = ({
	response,
	rootSeeds,
	clock,
}: {
	readonly response: Response | 'unreachable';
	readonly rootSeeds?: ReadonlyArray<number | string>;
	readonly clock?: { readonly sessionSeconds: number | string; readonly countdownSeconds: number | string };
}) => {
	const requests: Array<{ readonly method: string; readonly address: string; readonly contentType: string | undefined; readonly body: string }> = [];
	const client = HttpClient.make((request, url) => {
		requests.push({ method: request.method, address: url.toString(), contentType: request.headers['content-type'], body: bodyTextOf(request) });
		return response === 'unreachable'
			? Effect.fail(new HttpClientError.HttpClientError({ reason: new HttpClientError.TransportError({ request, cause: new Error('down') }) }))
			: Effect.succeed(HttpClientResponse.fromWeb(request, response));
	});
	const outcome = Effect.runPromise(sendNewRoomRequest({ pageOrigin: PAGE_ORIGIN, actors: ACTORS, config: CONFIG, rootSeeds, clock }).pipe(Effect.provideService(HttpClient.HttpClient, client)));
	return { outcome, requests };
};

describe('sendNewRoomRequest', () => {
	it('posts the actors, an agent with its config, and the config of the app, as JSON, with no root seeds when none were typed', async () => {
		const { outcome, requests } = askWith({ response: Response.json({ roomId: 'r1' }, { status: 201 }) });
		expect(await outcome).toEqual({ roomId: 'r1' });
		expect(requests).toEqual([{ method: 'POST', address: `${PAGE_ORIGIN}/api/rooms`, contentType: 'application/json', body: '{"actors":[{"type":"person"},{"type":"agent","id":"0","config":{"depth":2}}],"config":{"handSize":7,"answering":true,"audience":"everyone"}}' }]);
	});

	it('posts the root seeds typed, as they were typed', async () => {
		const { outcome, requests } = askWith({ response: Response.json({ roomId: 'r1' }, { status: 201 }), rootSeeds: [7, 'x'] });
		await outcome;
		expect(JSON.parse(requests[0]?.body ?? '')).toEqual({ actors: ACTORS, config: CONFIG, rootSeeds: [7, 'x'] });
	});

	it("posts an async app's length and countdown, as they were typed", async () => {
		const { outcome, requests } = askWith({ response: Response.json({ roomId: 'r1' }, { status: 201 }), clock: { sessionSeconds: 12, countdownSeconds: 'soon' } });
		await outcome;
		expect(JSON.parse(requests[0]?.body ?? '')).toEqual({ actors: ACTORS, config: CONFIG, sessionSeconds: 12, countdownSeconds: 'soon' });
	});

	it('gives the room opened, also when seating its actors failed', async () => {
		expect(await askWith({ response: Response.json({ roomId: 'r1', message: 'Agent 2 failed' }, { status: 201 }) }).outcome).toEqual({ roomId: 'r1' });
	});

	it('gives why no room was opened, in the proxy\'s words, or that it could not be opened when it did not say', async () => {
		expect(await askWith({ response: Response.json({ message: 'a room needs an actor for each place' }, { status: 400 }) }).outcome).toEqual({ message: 'a room needs an actor for each place' });
		expect(await askWith({ response: Response.json({}, { status: 400 }) }).outcome).toEqual({ message: 'the room could not be opened' });
	});

	it('says so when the response cannot be read, or the server cannot be reached', async () => {
		expect(await askWith({ response: new Response('<html>', { status: 500 }) }).outcome).toEqual({ message: 'the server gave no answer it could read' });
		expect(await askWith({ response: 'unreachable' }).outcome).toEqual({ message: 'the server cannot be reached' });
	});
});

describe('rootSeedsTypedOf', () => {
	it('is none when nothing was typed, for root seeds drawn at random', () => {
		expect([rootSeedsTypedOf(''), rootSeedsTypedOf('   ')]).toEqual([undefined, undefined]);
	});

	it('reads each part between commas as a number where it is one, and keeps the text typed otherwise, for the proxy to refuse', () => {
		expect(rootSeedsTypedOf(' 1, 2 ,30')).toEqual([1, 2, 30]);
		expect(rootSeedsTypedOf('1, x, -2, 1.5')).toEqual([1, 'x', '-2', '1.5']);
	});
});
