/** The request the room page sends a person's action with, on an HTTP client made up for the test. */
import { Effect } from 'effect';
import { HttpClient, HttpClientError, type HttpClientRequest, HttpClientResponse } from 'effect/http';
import { describe, expect, it } from 'vitest';
import { sendActionByRequest } from '../action_request.ts';

const PAGE_ORIGIN = 'http://localhost:5181';

/** A request as the made-up client was given it: its method, its address, its headers and its body as text. */
type SentRequest = { readonly method: string; readonly address: string; readonly contentType: string | undefined; readonly body: string };

/** The body of `request` as text: a JSON body is kept as bytes. */
const bodyTextOf = (request: HttpClientRequest.HttpClientRequest): string => (request.body._tag === 'Uint8Array' ? new TextDecoder().decode(request.body.body) : '');

/** Sends an action of actor 2 of the room `r 1`, for scene 3, on a client that responds to every request with `response` (or cannot reach the server, for `unreachable`), and gives what the page is told and the requests the client was given. */
const sendWith = (response: Response | 'unreachable') => {
	const requests: Array<SentRequest> = [];
	const client = HttpClient.make((request, url) => {
		requests.push({ method: request.method, address: url.toString(), contentType: request.headers['content-type'], body: bodyTextOf(request) });
		return response === 'unreachable'
			? Effect.fail(new HttpClientError.HttpClientError({ reason: new HttpClientError.TransportError({ request, cause: new Error('down') }) }))
			: Effect.succeed(HttpClientResponse.fromWeb(request, response));
	});
	const notice = Effect.runPromise(sendActionByRequest({ pageOrigin: PAGE_ORIGIN, roomId: 'r 1', actorIndex: 2, scene: 3, action: { target: 1 } }).pipe(Effect.provideService(HttpClient.HttpClient, client)));
	return { notice, requests };
};

describe('sendActionByRequest', () => {
	it('posts the actor, the scene they were shown and the action, as JSON, to the room', async () => {
		const { notice, requests } = sendWith(new Response(null, { status: 204 }));
		await notice;
		expect(requests).toEqual([{ method: 'POST', address: `${PAGE_ORIGIN}/api/rooms/r%201/actions`, contentType: 'application/json', body: '{"actorIndex":2,"scene":3,"action":{"target":1}}' }]);
	});

	it('gives nothing to say when the action was taken', async () => {
		expect(await sendWith(new Response(null, { status: 204 })).notice).toBe('');
	});

	it('gives what the room said when the action was not taken, and when the session failed after it was', async () => {
		expect(await sendWith(Response.json({ message: 'actor 2 is not active now' }, { status: 400 })).notice).toBe('actor 2 is not active now');
		expect(await sendWith(Response.json({ message: 'the tomaton failed at x: y' }, { status: 409 })).notice).toBe('the tomaton failed at x: y');
	});

	it('says the action was not taken when the room said nothing of why', async () => {
		expect(await sendWith(Response.json({}, { status: 400 })).notice).toBe('the action was not taken');
	});

	it('says so when the response cannot be read', async () => {
		expect(await sendWith(new Response('<html>', { status: 500 })).notice).toBe('the server gave no answer it could read');
		expect(await sendWith(Response.json({ message: 4 }, { status: 400 })).notice).toBe('the server gave no answer it could read');
	});

	it('says so when the server cannot be reached', async () => {
		expect(await sendWith('unreachable').notice).toBe('the server cannot be reached');
	});
});
