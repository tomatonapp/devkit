/**
 * Room ids: what names a room, and the directory of its artifact.
 *
 * A room id is a UUID version 7 (RFC 9562), written in the usual form of
 * 32 lowercase hexadecimal digits in groups of 8, 4, 4, 4 and 12:
 *
 *   01936b2e-1e85-7b4c-8f3a-5d2c9e7a4b10
 *
 * The first 12 digits are 48 bits of Unix time, in milliseconds, so room
 * ids sort as text in the order the rooms were opened. Nothing here reads a
 * clock or a source of randomness: whoever opens a room reads both.
 */

/** How many random bytes a room id is made from: 74 of their bits are used, 12 after the version and 62 after the variant. */
export const ROOM_ID_RANDOM_BYTES = 10;

/** The largest time a room id holds: 48 bits of milliseconds. */
const MAX_MILLISECONDS = 2 ** 48 - 1;

/** What a room id is written as: version 7 in the third group, the variant bits 10 at the start of the fourth, lowercase. */
const ROOM_ID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** A byte as two hexadecimal digits. */
const toHex = (byte: number): string => byte.toString(16).padStart(2, '0');

/** The eight bytes of a room id after its time: the version and 12 random bits, then the variant and 62 random bits. */
const bytesAfterTimeOf = (randomBytes: Uint8Array): ReadonlyArray<number> => {
	const [first = 0, second = 0, third = 0, ...rest] = randomBytes;
	return [(first & 0x0f) | 0x70, second, (third & 0x3f) | 0x80, ...rest];
};

/** The room id made from `milliseconds`, a Unix time, and `randomBytes`, `ROOM_ID_RANDOM_BYTES` of them; the same time and bytes always give the same id. Throws a `RangeError` when the time is not a whole number that 48 bits hold, or when there are not exactly that many bytes. */
export const roomIdOf = ({ milliseconds, randomBytes }: { readonly milliseconds: number; readonly randomBytes: Uint8Array }): string => {
	if (!Number.isSafeInteger(milliseconds) || milliseconds < 0 || milliseconds > MAX_MILLISECONDS) {
		throw new RangeError(`a room id holds a time of 0 to ${MAX_MILLISECONDS} milliseconds, not ${milliseconds}`);
	}
	if (randomBytes.length !== ROOM_ID_RANDOM_BYTES) {
		throw new RangeError(`a room id is made from ${ROOM_ID_RANDOM_BYTES} random bytes, not ${randomBytes.length}`);
	}
	const digits = milliseconds.toString(16).padStart(12, '0') + bytesAfterTimeOf(randomBytes).map(toHex).join('');
	return [digits.slice(0, 8), digits.slice(8, 12), digits.slice(12, 16), digits.slice(16, 20), digits.slice(20)].join('-');
};

/** Whether `written` is a room id, written in full. One that comes from outside is checked with this before it is joined to a path: hexadecimal digits and dashes alone can never name a path outside the folder it is looked for in. */
export const isRoomId = (written: string): boolean => ROOM_ID_SHAPE.test(written);
