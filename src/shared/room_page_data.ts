/** What the room page is given (`GET /api/rooms/<room id>`). It holds nothing of the browser and nothing of Node's, so the server writes it and the page reads it. */
import type { LocaleDirectory, RoomActor } from '@tomatonapp/session-controller';
import type { Config, ConfigNamesOfApp } from './config.ts';

/** Whose views the audience sees: no actor's. */
export const AUDIENCE = -1;

/** Who asks for the revealed views of a session that is over, the session with everything in it: no actor. */
export const REVEALED = -2;

/** What an app says in one locale directory, as the room page is given it: what the session controller reads, and the names of its configs and the description, which the page shows itself. */
export type RoomPageLocaleDirectory = LocaleDirectory & {
	readonly displayStrings: ConfigNamesOfApp;
	/** The description, in Markdown. */
	readonly description: string;
};

/** Words of the app as a page is given them: in which directory each of the app's locales are, which directory any other locale is shown, and each directory's, from which the page chooses. */
export type AppWords<DirectoryWords> = {
	readonly localeDirectories: Readonly<Record<string, string>>;
	readonly defaultLocaleDirectory: string;
	readonly directories: Readonly<Record<string, DirectoryWords>>;
};

/** The app's words as the room page is given them. */
export type RoomPageApp = AppWords<RoomPageLocaleDirectory>;

/** What was chosen for one agent actor of a room, and the number of its agent, which names its fields. */
export type AgentActorConfig = { readonly actorIndex: number; readonly agentNumber: number; readonly config: Config };

/** What the page of a room of either type is given. */
type RoomPageDataOfEveryType = {
	readonly roomId: string;
	/** The id of the app the room is of, which its address starts with. */
	readonly appId: string;
	/** The app's title. */
	readonly title: string;
	/** The name each actor goes by, in actor order, as the devkit's bar says it. */
	readonly names: ReadonlyArray<string>;
	/** The index of each actor who is a person. */
	readonly personIndices: ReadonlyArray<number>;
	/** The actors as the session controller is handed them. */
	readonly actors: ReadonlyArray<RoomActor>;
	readonly app: RoomPageApp;
	/** What was chosen for the app. */
	readonly config: Config;
	/** What was chosen for each agent actor, in actor order. */
	readonly agentActorConfigs: ReadonlyArray<AgentActorConfig>;
	/** The address of the frame's page, on the sandbox's port. */
	readonly frameAddress: string;
	/** The address the app's pictures are under, ending in `/`, on the sandbox's port: the picture `images/lake.png` of a description is at `<picturesAddress>lake.png`. */
	readonly picturesAddress: string;
	/** Whose views are shown when the address names nobody: the first person the scene waits for in a sync room, or the first person, or the audience. */
	readonly firstShown: number;
};

/** What the page of a sync room is given. */
export type SyncRoomPageData = RoomPageDataOfEveryType & {
	readonly type: 'sync';
	/** Whether the session was over when the page asked. */
	readonly isSessionOver: boolean;
	/** Whether the session has revealed views, which the page offers once it is over. */
	readonly hasRevealedViews: boolean;
};

/** What the page of an async room is given. Where its session stands is its socket's to say. */
export type AsyncRoomPageData = RoomPageDataOfEveryType & {
	readonly type: 'async';
	/** How long the session lasts, unless its rules end it before. */
	readonly sessionSeconds: number;
	/** How long the room was counted down to, from its opening. */
	readonly countdownSeconds: number;
};

export type RoomPageData = SyncRoomPageData | AsyncRoomPageData;
