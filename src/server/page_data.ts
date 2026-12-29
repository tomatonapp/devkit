/**
 * The data the devkit's pages ask for, as JSON: the room list's and a room
 * page's. Both are worked out from the app as it is now, read again for
 * every request, and from the rooms' artifacts.
 */
import { readHasRevealedViews } from '@tomatonapp/session-service';
import { messageOfInvalidApp } from '@tomatonapp/tomaton-app';
import { Data, Effect } from 'effect';
import { type DevkitResponse, jsonResponseOf } from './response.ts';
import { MAX_ROOT_SEED } from '../artifacts/artifacts.ts';
import type { OpenSessions } from './proxy/open_sessions.ts';
import { failingInWords, findRoom, listRooms, type RoomsFolder } from './proxy/proxy.ts';
import type { SessionInDatabase } from '../session_in_database.ts';
import type { ListedApp, RoomListData } from '../shared/room_list_data.ts';
import type { RoomPageData } from '../shared/room_page_data.ts';
import { picturesAddressOf } from '../shared/sandbox_addresses.ts';
import { firstShownOf, listedRoomOf, type NamedAgents, namesOfActors, personIndicesOf, roomActorsOf } from './rooms_shown.ts';
import { agentsOf, readServedApp, roomAppOf, type ServedApp, titleOf } from './served_app.ts';

/** What the pages' data is worked out from: the app, the rooms and the sessions of those opened, and the sandbox's origin, which the frame and the pictures are served from. */
export type PagesServed = {
	readonly appDirectory: string;
	readonly rooms: RoomsFolder;
	readonly sessions: OpenSessions;
	readonly sandboxOrigin: string;
};

/** The app cannot be read, or is not valid, and why, in words. */
export class AppUnreadable extends Data.TaggedError('AppUnreadable')<{ readonly message: string }> {}

/** The app as it is now, read and checked; `AppUnreadable` when it cannot be had. */
export const readAppNow = (appDirectory: string): Effect.Effect<ServedApp, AppUnreadable> =>
	readServedApp(appDirectory).pipe(
		Effect.catchTags({
			UnreadableDirectory: ({ path, message }) => Effect.fail(new AppUnreadable({ message: `${path}: ${message}` })),
			InvalidApp: (failure) => Effect.fail(new AppUnreadable({ message: messageOfInvalidApp(failure) })),
		}),
	);

/** What the room list shows of the app, and the app's agents, from the app as it is now; why it cannot be read, and no agents, when it cannot. */
const listedAppOf = (appDirectory: string): Effect.Effect<{ readonly app: ListedApp; readonly agents: NamedAgents }> =>
	readAppNow(appDirectory).pipe(
		Effect.map((appNow) => ({
			app: { title: titleOf(appNow), minActors: appNow.manifest.actors.min, maxActors: appNow.manifest.actors.max, agents: agentsOf(appNow) },
			agents: agentsOf(appNow),
		})),
		Effect.catchTag('AppUnreadable', ({ message }) => Effect.succeed({ app: { message }, agents: [] })),
	);

/** The room list's data, the response to GET /api/rooms; a folder of rooms that cannot be listed lists none. */
export const roomListDataResponseOf = (served: PagesServed): Effect.Effect<DevkitResponse> =>
	Effect.gen(function* () {
		const { app, agents } = yield* listedAppOf(served.appDirectory);
		const listed = yield* failingInWords(listRooms(served.rooms)).pipe(Effect.orElseSucceed(() => []));
		const data: RoomListData = {
			appId: served.rooms.appId,
			app,
			rooms: listed.map((room) => listedRoomOf({ listed: room, agents })),
			roomsFolder: `${served.rooms.artifactDirectory}/${served.rooms.appId}`,
			maxRootSeed: MAX_ROOT_SEED,
		};
		return jsonResponseOf({ status: 200, body: data });
	});

/** What the room page is told of the session of `service`: where it stands, and whether it has revealed views. */
const readSessionForPage = ({ service }: Pick<SessionInDatabase, 'service'>) =>
	Effect.gen(function* () {
		return { standing: yield* service.readSceneStanding(), hasRevealedViews: yield* readHasRevealedViews(yield* service.readRecord()) };
	});

/** The data of the room page of the room `roomId`, from the app as it is now. */
const roomPageDataOf = ({ served, roomId, appNow }: { readonly served: PagesServed; readonly roomId: string; readonly appNow: ServedApp }) =>
	Effect.gen(function* () {
		const { artifact, start } = yield* failingInWords(findRoom({ rooms: served.rooms, roomId }));
		const { standing, hasRevealedViews } = yield* failingInWords(
			served.sessions.inLine({ roomId: artifact.roomId, effect: served.sessions.sessionOf(artifact).pipe(Effect.flatMap(readSessionForPage)) }),
		);
		const { actors } = start;
		return {
			roomId: artifact.roomId,
			appId: served.rooms.appId,
			title: titleOf(appNow),
			names: namesOfActors({ actors, agents: agentsOf(appNow) }),
			personIndices: personIndicesOf(actors),
			actors: roomActorsOf({ actors, files: appNow.files }),
			app: roomAppOf(appNow),
			frameAddress: `${served.sandboxOrigin}/`,
			picturesAddress: picturesAddressOf(served.sandboxOrigin),
			firstShown: firstShownOf({ standing, actors }),
			isSessionOver: standing.isOver,
			hasRevealedViews,
		} satisfies RoomPageData;
	});

/** The response to GET /api/rooms/<room id>: the room page's data; 404 with why for a room that cannot be found or read, 500 with why when the app cannot be read. */
export const roomPageDataResponseOf = ({ served, roomId }: { readonly served: PagesServed; readonly roomId: string }): Effect.Effect<DevkitResponse> =>
	readAppNow(served.appDirectory).pipe(
		Effect.flatMap((appNow) => roomPageDataOf({ served, roomId, appNow })),
		Effect.map((data) => jsonResponseOf({ status: 200, body: data })),
		Effect.catchTags({
			AppUnreadable: ({ message }) => Effect.succeed(jsonResponseOf({ status: 500, body: { message: `The app cannot be read: ${message}` } })),
			RoomOperationFailed: ({ message }) => Effect.succeed(jsonResponseOf({ status: 404, body: { message } })),
		}),
	);
