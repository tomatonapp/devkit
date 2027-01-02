/**
 * What goes over the addresses under `/api/`, spelled once: what the pages
 * send, as types, and what the server responds with, as schemas the pages
 * read the response with and types the server writes it to.
 *
 * The server reads a request with schemas of its own, stricter than these
 * types (`server/proxy/proxy.ts`), since a request is not to be trusted to
 * be what the pages send.
 */
import type { RecordedSecond, TomatonAction } from '@tomatonapp/session-controller';
import { Schema } from 'effect';

/** A config as a page sends it: each field as it was chosen, a whole number as it was typed where it was not written as one, so that the proxy refuses it in its own words. */
export type SentConfig = Readonly<Record<string, boolean | number | string>>;

/** An actor of a new room as a page asks for it: a person, or one of the app's agents by its id (its number), with the actor's config. */
export type NewActor = { readonly type: 'person' } | { readonly type: 'agent'; readonly id: string; readonly config: SentConfig };

/** What a page sends to open a room (POST /api/rooms): an actor for each place, the config of the app, and the root seeds as they were typed, each a number where it was written as one, so that the proxy refuses the rest in its own words; none for root seeds drawn at random. Of an async app, also how long the session lasts and how long it is counted down to, in seconds, each likewise as it was typed. */
export type NewRoomRequest = {
	readonly actors: ReadonlyArray<NewActor>;
	readonly config: SentConfig;
	readonly rootSeeds?: ReadonlyArray<number | string>;
	readonly sessionSeconds?: number | string;
	readonly countdownSeconds?: number | string;
};

/** What a page sends with a person's action (POST /api/rooms/<room id>/actions): the actor who sends it, the scene they were shown, and the action. */
export type SentAction = {
	readonly actorIndex: number;
	readonly scene: number;
	readonly action: TomatonAction;
};

/** Why an address gave nothing of what it was asked, or what went wrong: the body of a refusal, whatever its status. */
export const RefusalResponse = Schema.Struct({ message: Schema.String });
export type RefusalResponse = typeof RefusalResponse.Type;

/** What POST /api/rooms responds with: the room it opened (201), with why its session failed as its agents proceeded it, if it did, as the room is kept all the same; or why it opened none. */
export const NewRoomResponse = Schema.Struct({ roomId: Schema.optionalKey(Schema.String), message: Schema.optionalKey(Schema.String) });
export type NewRoomResponse = typeof NewRoomResponse.Type;

/** The body POST /api/rooms/<room id>/actions responds with: why the action was not taken (400), or why the session failed as it was proceeded after it, or that the room is an async one, which takes its actions over its socket (409). It responds with 204, with no body, when the action was taken. */
export const ActionResponse = Schema.Struct({ message: Schema.optionalKey(Schema.String) });
export type ActionResponse = typeof ActionResponse.Type;

/** What GET /api/rooms/<room id>/seconds responds with: the seconds from the one asked for, in order, fewer at the end of the session and none past it. */
export type RoomSecondsResponse = { readonly seconds: ReadonlyArray<RecordedSecond> };
