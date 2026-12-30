/** The requests the pages ask for a page's data with, on an HTTP client made up for the test. */
import { Effect } from 'effect';
import { HttpClient, HttpClientError, HttpClientResponse } from 'effect/http';
import { describe, expect, it } from 'vitest';
import { requestRoomListData, requestRoomPageData, requestRoomSeconds } from '../page_data_request.ts';

const PAGE_ORIGIN = 'http://localhost:5181';

/** What `request` gives, or why it gives nothing, on a client that responds to every request with `response` (or cannot reach the server, for `unreachable`), and the addresses asked. */
const outcomeWith = async <PageData>({ response, request }: { readonly response: Response | 'unreachable'; readonly request: Effect.Effect<PageData, { readonly message: string }, HttpClient.HttpClient> }) => {
	const asked: Array<string> = [];
	const client = HttpClient.make((sent, url) => {
		asked.push(`${sent.method} ${url.toString()}`);
		return response === 'unreachable'
			? Effect.fail(new HttpClientError.HttpClientError({ reason: new HttpClientError.TransportError({ request: sent, cause: new Error('down') }) }))
			: Effect.succeed(HttpClientResponse.fromWeb(sent, response));
	});
	const outcome = await Effect.runPromise(
		request.pipe(
			Effect.provideService(HttpClient.HttpClient, client),
			Effect.match({ onSuccess: (data) => ({ data }), onFailure: ({ message }) => ({ message }) }),
		),
	);
	return { outcome, asked };
};

describe('requestRoomListData', () => {
	it("gets the room list's data, as the server wrote it", async () => {
		const { outcome, asked } = await outcomeWith({ response: Response.json({ appId: 'g', rooms: [] }), request: requestRoomListData(PAGE_ORIGIN) });
		expect(outcome).toEqual({ data: { appId: 'g', rooms: [] } });
		expect(asked).toEqual([`GET ${PAGE_ORIGIN}/api/rooms`]);
	});

	it('says so when the server cannot be reached', async () => {
		expect((await outcomeWith({ response: 'unreachable', request: requestRoomListData(PAGE_ORIGIN) })).outcome).toEqual({ message: 'the server cannot be reached' });
	});
});

describe('requestRoomPageData', () => {
	it("gets the room's data, from the room's address", async () => {
		const { outcome, asked } = await outcomeWith({ response: Response.json({ roomId: 'r 1' }), request: requestRoomPageData({ pageOrigin: PAGE_ORIGIN, roomId: 'r 1' }) });
		expect(outcome).toEqual({ data: { roomId: 'r 1' } });
		expect(asked).toEqual([`GET ${PAGE_ORIGIN}/api/rooms/r%201`]);
	});

	it('gives why the server gave no data, or that its response cannot be read', async () => {
		const request = requestRoomPageData({ pageOrigin: PAGE_ORIGIN, roomId: 'r' });
		expect((await outcomeWith({ response: Response.json({ message: 'there is no room r' }, { status: 404 }), request })).outcome).toEqual({ message: 'there is no room r' });
		expect((await outcomeWith({ response: new Response('<html>', { status: 500 }), request })).outcome).toEqual({ message: 'the server gave no answer it could read' });
		expect((await outcomeWith({ response: new Response('<html>', { status: 200 }), request })).outcome).toEqual({ message: 'the server gave no answer it could read' });
	});
});

describe('requestRoomSeconds', () => {
	it('gets the seconds of the viewer from the second named, or why there are none', async () => {
		const request = requestRoomSeconds({ pageOrigin: PAGE_ORIGIN, roomId: 'r', actorIndex: 1, from: 10 });
		const seconds = [{ second: 10, lines: [{ elapsedMilliseconds: 10_020, view: { place: 1 } }] }];
		const { outcome, asked } = await outcomeWith({ response: Response.json({ seconds }), request });
		expect([outcome, asked]).toEqual([{ data: seconds }, [`GET ${PAGE_ORIGIN}/api/rooms/r/seconds?actor=1&from=10`]]);
		expect((await outcomeWith({ response: Response.json({ message: 'the session is not over' }, { status: 409 }), request })).outcome).toEqual({ message: 'the session is not over' });
	});
});
