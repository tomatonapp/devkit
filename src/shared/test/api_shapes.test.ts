/** The responses of the addresses under `/api/`, read with their schemas as the pages read them. */
import { Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { ActionResponse, NewRoomResponse, RefusalResponse } from '../api_shapes.ts';

/** What `schema` reads of `value`, or undefined when it does not fit. */
const readOf = <S extends Schema.Top & { readonly DecodingServices: never }>({ schema, value }: { readonly schema: S; readonly value: unknown }): S['Type'] | undefined =>
	Schema.decodeUnknownOption(schema)(value).pipe((read) => (read._tag === 'Some' ? read.value : undefined));

describe('RefusalResponse', () => {
	it('is why, in words, and nothing else fits it', () => {
		expect([readOf({ schema: RefusalResponse, value: { message: 'no room' } }), readOf({ schema: RefusalResponse, value: {} }), readOf({ schema: RefusalResponse, value: { message: 4 } })]).toEqual([
			{ message: 'no room' },
			undefined,
			undefined,
		]);
	});
});

describe('NewRoomResponse', () => {
	it('is the room opened, with why seating failed if it did, or why none was opened', () => {
		expect(readOf({ schema: NewRoomResponse, value: { roomId: 'r1' } })).toEqual({ roomId: 'r1' });
		expect(readOf({ schema: NewRoomResponse, value: { roomId: 'r1', message: 'Agent 2 failed' } })).toEqual({ roomId: 'r1', message: 'Agent 2 failed' });
		expect(readOf({ schema: NewRoomResponse, value: { message: 'a room needs an actor for each place' } })).toEqual({ message: 'a room needs an actor for each place' });
	});
});

describe('ActionResponse', () => {
	it('is why, when it says it', () => {
		expect([readOf({ schema: ActionResponse, value: { message: 'not active' } }), readOf({ schema: ActionResponse, value: {} }), readOf({ schema: ActionResponse, value: { message: 4 } })]).toEqual([
			{ message: 'not active' },
			{},
			undefined,
		]);
	});
});
