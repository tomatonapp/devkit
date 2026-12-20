/**
 * The request the devkit's room page sends a person's action with: the room's
 * socket is only read, so an action goes as a request, which has a response.
 *
 * It says who sends, by the actor's index, which on the site the user
 * session will say. What the action did is not in the response: it comes over
 * the socket, as to every page of the room.
 */
import type { TomatonAction } from '@tomatonapp/session-controller';
import { Effect } from 'effect';
import { HttpClient, HttpClientRequest, HttpClientResponse } from 'effect/http';
import { roomActionsAddressOf } from '../../shared/api_addresses.ts';
import { ActionResponse, type SentAction } from '../../shared/api_shapes.ts';

/** The status of a response with no body: the action was taken. */
const NO_CONTENT = 204;

/** What the room responded to an action with, in words for the page's bar: '' when it was taken, and what went wrong otherwise. */
const noticeOf = (response: HttpClientResponse.HttpClientResponse): Effect.Effect<string> => {
	if (response.status === NO_CONTENT) {
		return Effect.succeed('');
	}
	const isTaken = response.status >= 200 && response.status < 300;
	return HttpClientResponse.schemaBodyJson(ActionResponse)(response).pipe(
		Effect.map(({ message }) => message ?? (isTaken ? '' : 'the action was not taken')),
		Effect.orElseSucceed(() => 'the server gave no answer it could read'),
	);
};

/** Sends the action of actor `actorIndex` of the room `roomId`, on the host of `pageOrigin`, for the scene they were shown, and gives the room's response in words ('' when it was taken). It never fails: a server that cannot be reached is said in words too. */
export const sendActionByRequest = ({
	pageOrigin,
	roomId,
	actorIndex,
	scene,
	action,
}: {
	readonly pageOrigin: string;
	readonly roomId: string;
	readonly actorIndex: number;
	readonly scene: number;
	readonly action: TomatonAction;
}): Effect.Effect<string, never, HttpClient.HttpClient> =>
	HttpClient.execute(HttpClientRequest.post(roomActionsAddressOf({ pageOrigin, roomId })).pipe(HttpClientRequest.bodyJsonUnsafe({ actorIndex, scene, action } satisfies SentAction))).pipe(
		Effect.matchEffect({ onFailure: () => Effect.succeed('the server cannot be reached'), onSuccess: noticeOf }),
	);
