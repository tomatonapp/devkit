/** Room ids: a UUID version 7, made from a time and random bytes, and the check of one given from outside. */
import { describe, expect, it } from 'vitest';
import { isRoomId, ROOM_ID_RANDOM_BYTES, roomIdOf } from '../room_id.ts';

/** `ROOM_ID_RANDOM_BYTES` bytes, each `byte`. */
const bytesOf = (byte: number): Uint8Array => new Uint8Array(ROOM_ID_RANDOM_BYTES).fill(byte);

/** The 32 hexadecimal digits of a room id, without its dashes. */
const digitsOf = (roomId: string): string => roomId.replaceAll('-', '');

describe('roomIdOf', () => {
	it("gives the example UUID version 7 of RFC 9562 (appendix A.6) for that example's time and random bits", () => {
		const randomBytes = Uint8Array.from([0x0c, 0xc3, 0x18, 0xc4, 0xdc, 0x0c, 0x0c, 0x07, 0x39, 0x8f]);
		expect(roomIdOf({ milliseconds: 0x017f22e279b0, randomBytes })).toBe('017f22e2-79b0-7cc3-98c4-dc0c0c07398f');
	});

	it('is written in groups of 8, 4, 4, 4 and 12 lowercase hexadecimal digits', () => {
		expect(roomIdOf({ milliseconds: 1_764_000_000_000, randomBytes: bytesOf(0xab) })).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
	});

	it.each([0x00, 0xff, 0x5a])('has the version 7 in its 13th digit and the variant bits 10 at the start of its 17th, whatever the random bytes (all %i)', (byte) => {
		const digits = digitsOf(roomIdOf({ milliseconds: 1_764_000_000_000, randomBytes: bytesOf(byte) }));
		expect(digits[12]).toBe('7');
		expect(Number.parseInt(digits[16] ?? '', 16) >> 2).toBe(0b10);
	});

	it('holds the time in its first 48 bits, to be read back', () => {
		for (const milliseconds of [0, 1, 1_764_000_000_000, 2 ** 48 - 1]) {
			expect(Number.parseInt(digitsOf(roomIdOf({ milliseconds, randomBytes: bytesOf(0x77) })).slice(0, 12), 16)).toBe(milliseconds);
		}
	});

	it('keeps 74 random bits: the low four of the first byte, the second, the low six of the third, and the rest', () => {
		const randomBytes = Uint8Array.from([0xf1, 0x23, 0xc5, 0x67, 0x89, 0xab, 0xcd, 0xef, 0x01, 0x23]);
		expect(roomIdOf({ milliseconds: 0, randomBytes })).toBe('00000000-0000-7123-8567-89abcdef0123');
	});

	it('sorts as text in the order of its time, whatever the random bytes', () => {
		const times = [1_764_000_000_000, 1_764_000_000_001, 1_764_000_000_255, 1_764_000_000_256, 1_764_000_100_000];
		const roomIds = times.map((milliseconds, index) => roomIdOf({ milliseconds, randomBytes: bytesOf(0xff - index) }));
		expect([...roomIds].sort()).toEqual(roomIds);
	});

	it('is the same for the same time and bytes, and another for other bytes', () => {
		const made = (byte: number) => roomIdOf({ milliseconds: 1_764_000_000_000, randomBytes: bytesOf(byte) });
		expect(made(1)).toBe(made(1));
		expect(made(2)).not.toBe(made(1));
	});

	it.each([-1, 0.5, 2 ** 48, Number.NaN])('throws for a time of %d milliseconds, which 48 bits of whole milliseconds do not hold', (milliseconds) => {
		expect(() => roomIdOf({ milliseconds, randomBytes: bytesOf(0) })).toThrow(RangeError);
	});

	it.each([9, 11])('throws for %i random bytes', (count) => {
		expect(() => roomIdOf({ milliseconds: 0, randomBytes: new Uint8Array(count) })).toThrow(RangeError);
	});
});

describe('isRoomId', () => {
	it('takes every room id roomIdOf makes', () => {
		expect([0x00, 0xff, 0x5a].map((byte) => isRoomId(roomIdOf({ milliseconds: 1_764_000_000_000, randomBytes: bytesOf(byte) })))).toEqual([true, true, true]);
	});

	it.each([
		['uppercase digits', '017F22E2-79B0-7CC3-98C4-DC0C0C07398F'],
		['another version', '017f22e2-79b0-4cc3-98c4-dc0c0c07398f'],
		['another variant', '017f22e2-79b0-7cc3-c8c4-dc0c0c07398f'],
		['no dashes', '017f22e279b07cc398c4dc0c0c07398f'],
		['the start of an id alone', '017f22e2'],
		['a digit too many', '017f22e2-79b0-7cc3-98c4-dc0c0c07398f0'],
		['a letter that is not a hexadecimal digit', '017f22e2-79b0-7cc3-98c4-dc0c0c07398g'],
		['a path above the folder', '..'],
		['a path in it', '017f22e2-79b0-7cc3-98c4-dc0c0c07398f/..'],
		['a path before it', '../017f22e2-79b0-7cc3-98c4-dc0c0c07398f'],
		['a room number', '1'],
		['nothing', ''],
	])('refuses %s', (_label, written) => {
		expect(isRoomId(written)).toBe(false);
	});
});
