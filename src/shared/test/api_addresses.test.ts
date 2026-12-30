/** The addresses under `/api/`, as the pages ask them on the page's own host: each the server's route, with the room id written in. */
import { describe, expect, it } from 'vitest';
import { ROOM_ACTIONS_ROUTE, ROOM_ROUTE, ROOMS_ROUTE, roomAddressOf, roomActionsAddressOf, roomSecondsAddressOf, roomSocketAddressOf, roomsAddressOf } from '../api_addresses.ts';

const PAGE_ORIGIN = 'http://localhost:5181';

describe('the addresses the pages ask', () => {
	it("are the server's routes on the page's host", () => {
		expect(roomsAddressOf(PAGE_ORIGIN)).toBe(`${PAGE_ORIGIN}${ROOMS_ROUTE}`);
		expect(roomAddressOf({ pageOrigin: PAGE_ORIGIN, roomId: 'r1' })).toBe(`${PAGE_ORIGIN}${ROOM_ROUTE.replace(':roomId', 'r1')}`);
		expect(roomActionsAddressOf({ pageOrigin: PAGE_ORIGIN, roomId: 'r1' })).toBe(`${PAGE_ORIGIN}${ROOM_ACTIONS_ROUTE.replace(':roomId', 'r1')}`);
	});

	it('write the room id so that it is one part of the address, whatever it holds', () => {
		expect(roomAddressOf({ pageOrigin: PAGE_ORIGIN, roomId: 'a/b' })).toBe(`${PAGE_ORIGIN}/api/rooms/a%2Fb`);
		expect(roomActionsAddressOf({ pageOrigin: PAGE_ORIGIN, roomId: 'r 1' })).toBe(`${PAGE_ORIGIN}/api/rooms/r%201/actions`);
	});
});

describe('roomSecondsAddressOf', () => {
	it("says whose seconds they are and from which on, the audience's and second 0 too", () => {
		expect(roomSecondsAddressOf({ pageOrigin: PAGE_ORIGIN, roomId: 'r 1', actorIndex: -1, from: 0 })).toBe(`${PAGE_ORIGIN}/api/rooms/r%201/seconds?actor=-1&from=0`);
	});
});

describe('roomSocketAddressOf', () => {
	it("is the room's socket for the actor, on the page's own host", () => {
		expect(roomSocketAddressOf({ pageOrigin: PAGE_ORIGIN, roomId: 'r 1', actorIndex: -1 })).toBe('ws://localhost:5181/api/rooms/r%201/socket?actor=-1');
	});

	it('is a secure socket for a page served securely', () => {
		expect(roomSocketAddressOf({ pageOrigin: 'https://example.test', roomId: 'r', actorIndex: 2 })).toBe('wss://example.test/api/rooms/r/socket?actor=2');
	});
});
