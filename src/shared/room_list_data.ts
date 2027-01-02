/** What the room list is given (`GET /api/rooms`). It holds nothing of the browser and nothing of Node's, so the server writes it and the page reads it. */
import type { ChoosableConfig, ConfigNamesOfApp } from './config.ts';
import type { AppWords } from './room_page_data.ts';

/** One actor of a listed room, by the name they take part under: `Actor <their actor number>` for a person, and the app's name for an agent. */
export type ListedActor = {
	readonly name: string;
	readonly isPerson: boolean;
};

/** One room of the list: who takes part, or why it cannot be read. Where its session stands is the room page's to say. */
export type ListedRoom = { readonly roomId: string; readonly actors: ReadonlyArray<ListedActor> } | { readonly roomId: string; readonly message: string };

/** One agent of the app, as the form offers it, with what may be chosen for an actor of it. */
export type ListedAgent = { readonly id: string; readonly name: string; readonly config: ChoosableConfig };

/** How a session of the app goes: scene by scene, or tick by tick, for as many whole seconds as whoever opens a room chooses, from `min` to `max`, which may be the same. */
export type ListedAppType = { readonly type: 'sync' } | { readonly type: 'async'; readonly sessionSeconds: { readonly min: number; readonly max: number } };

/** What the room list shows of an app that can be read, and the form opens a room of. */
export type ReadableApp = {
	readonly title: string;
	readonly minActors: number;
	readonly maxActors: number;
	readonly agents: ReadonlyArray<ListedAgent>;
	/** What may be chosen for a session of the app. */
	readonly config: ChoosableConfig;
	/** The names of every config, in each of the app's locale directories. */
	readonly configNames: AppWords<ConfigNamesOfApp>;
} & ListedAppType;

/** The app as the room list shows it; or why it cannot be read. */
export type ListedApp = ReadableApp | { readonly message: string };

export type RoomListData = {
	/** The app's id, which a room's address starts with. */
	readonly appId: string;
	readonly app: ListedApp;
	/** The rooms, the latest opened first. */
	readonly rooms: ReadonlyArray<ListedRoom>;
	/** The folder the rooms are kept in, as the page says it. */
	readonly roomsFolder: string;
	/** The largest root seed the form takes, as its hint says it. */
	readonly maxRootSeed: number;
};
