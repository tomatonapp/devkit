/** What the room list is given (`GET /api/rooms`). It holds nothing of the browser and nothing of Node's, so the server writes it and the page reads it. */

/** One actor of a listed room, by the name they take part under: `Actor <their actor number>` for a person, and the app's name for an agent. */
export type ListedActor = {
	readonly name: string;
	readonly isPerson: boolean;
};

/** One room of the list: who takes part, or why it cannot be read. Where its session stands is the room page's to say. */
export type ListedRoom = { readonly roomId: string; readonly actors: ReadonlyArray<ListedActor> } | { readonly roomId: string; readonly message: string };

/** One agent of the app, as the form offers it. */
export type ListedAgent = { readonly id: string; readonly name: string };

/** What the room list shows of the app, and the form opens a room of; or why its app cannot be read. */
export type ListedApp = { readonly title: string; readonly minActors: number; readonly maxActors: number; readonly agents: ReadonlyArray<ListedAgent> } | { readonly message: string };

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
