/** The request the room list's form opens a room with (`POST /api/rooms`), and what came of it, read from the response with a schema (`NewRoomResponse`). */
import { Effect } from 'effect';
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';
import { roomsAddressOf } from '../../shared/api_addresses.ts';
import { type NewActor, type NewRoomRequest, NewRoomResponse, type SentConfig } from '../../shared/api_shapes.ts';

/** What came of asking for a room: the room opened, or why none was, in words for the page. */
export type NewRoomOutcome = { readonly roomId: string } | { readonly message: string };

/** The root seeds as typed, separated by commas, each a number where it is written as one and the text typed otherwise, so that the proxy refuses it in its own words. None when nothing was typed, for root seeds drawn at random. */
export const rootSeedsTypedOf = (written: string): ReadonlyArray<number | string> | undefined =>
	written.trim() === '' ? undefined : written.split(',').map((part) => (/^\s*\d+\s*$/u.test(part) ? Number(part) : part.trim()));

/** The proxy's response, read: the room it opened, or why it opened none. */
const outcomeOfResponse = (response: HttpClientResponse.HttpClientResponse): Effect.Effect<NewRoomOutcome> =>
	HttpClientResponse.schemaBodyJson(NewRoomResponse)(response).pipe(
		Effect.map(({ roomId, message }): NewRoomOutcome => (roomId === undefined ? { message: message ?? 'the room could not be opened' } : { roomId })),
		Effect.orElseSucceed((): NewRoomOutcome => ({ message: 'the server gave no answer it could read' })),
	);

/** A room to ask for: who takes part, the config of the app, the root seeds typed, none for ones drawn at random, and, of an async app alone, its session's length and its countdown (`clock`). */
type AskedRoom = {
	readonly actors: ReadonlyArray<NewActor>;
	readonly config: SentConfig;
	readonly rootSeeds: ReadonlyArray<number | string> | undefined;
	readonly clock?: Pick<NewRoomRequest, 'sessionSeconds' | 'countdownSeconds'> | undefined;
};

/** What is sent to open a room: nothing is said of root seeds none of which were typed. */
const newRoomRequestOf = ({ actors, config, rootSeeds, clock }: AskedRoom): NewRoomRequest => ({ actors, config, ...(rootSeeds === undefined ? {} : { rootSeeds }), ...clock });

/** Asks the proxy on the host of `pageOrigin` to open a room. It never fails: a server that cannot be reached is said in words too. */
export const sendNewRoomRequest = ({
	pageOrigin,
	...asked
}: AskedRoom & {
	readonly pageOrigin: string;
}): Effect.Effect<NewRoomOutcome, never, HttpClient.HttpClient> =>
	HttpClient.execute(HttpClientRequest.post(roomsAddressOf(pageOrigin)).pipe(HttpClientRequest.bodyJsonUnsafe(newRoomRequestOf(asked)))).pipe(
		Effect.matchEffect({ onFailure: () => Effect.succeed<NewRoomOutcome>({ message: 'the server cannot be reached' }), onSuccess: outcomeOfResponse }),
	);
