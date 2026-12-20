/**
 * The icon of a person on this computer: a plain head and shoulders, which
 * the devkit hands the frame for every person. It is drawn here pixel by
 * pixel and written as a PNG with Node's own zlib, so the devkit needs no
 * picture file and no image library.
 */
import { crc32, deflateSync } from 'node:zlib';

/** How many pixels a side the icon is: plenty for a panel. */
export const PERSON_ICON_SIZE = 64;

/** The colour of the figure, red, green, blue and opacity: a grey that reads on a light page and a dark one. */
const FIGURE_COLOUR = [0x8a, 0x90, 0xa6, 0xff] as const;
/** The colour of the disc behind it. */
const DISC_COLOUR = [0xe4, 0xe6, 0xee, 0xff] as const;

/** The colour of the pixel at (`x`, `y`), in a box of `size`: the head and the shoulders, on a disc, and nothing around the disc. */
const colourAt = ({ x, y, size }: { readonly x: number; readonly y: number; readonly size: number }): ReadonlyArray<number> => {
	const unit = size / 64;
	const [centreX, centreY] = [(x + 0.5) / unit - 32, (y + 0.5) / unit - 32];
	if (Math.hypot(centreX, centreY) > 31) {
		return [0, 0, 0, 0];
	}
	const isHead = Math.hypot(centreX, centreY + 8) <= 11;
	const isShoulders = centreY >= 8 && Math.hypot(centreX / 1.15, centreY - 26) <= 18;
	return isHead || isShoulders ? FIGURE_COLOUR : DISC_COLOUR;
};

/** One chunk of a PNG: its length, its type, its data and the CRC of the type and the data. */
const chunkOf = ({ type, data }: { readonly type: string; readonly data: Uint8Array }): Buffer => {
	const typeBytes = Buffer.from(type, 'latin1');
	const length = Buffer.alloc(4);
	length.writeUInt32BE(data.length);
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])) >>> 0);
	return Buffer.concat([length, typeBytes, data, crc]);
};

/** The rows of the picture as a PNG's image data holds them before it is compressed: each row a filter byte (none) and its pixels. */
const scanlinesOf = (size: number): Buffer => {
	const rows = Array.from({ length: size }, (_, y) => Buffer.from([0, ...Array.from({ length: size }, (__, x) => colourAt({ x, y, size })).flat()]));
	return Buffer.concat(rows);
};

/** The icon as the bytes of a PNG, `size` pixels a side, 8 bits for each of red, green, blue and opacity. */
export const personIconPngOf = (size: number = PERSON_ICON_SIZE): Uint8Array => {
	const header = Buffer.alloc(13);
	header.writeUInt32BE(size, 0);
	header.writeUInt32BE(size, 4);
	header.set([8, 6, 0, 0, 0], 8);
	return new Uint8Array(
		Buffer.concat([
			Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
			chunkOf({ type: 'IHDR', data: header }),
			chunkOf({ type: 'IDAT', data: deflateSync(scanlinesOf(size)) }),
			chunkOf({ type: 'IEND', data: new Uint8Array(0) }),
		]),
	);
};

/** The bytes of a PNG as a data: URL, as the frame is handed an icon. */
export const pngDataUrlOf = (bytes: Uint8Array): string => `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;

/** The icon of a person, as a data: URL. */
export const PERSON_ICON = pngDataUrlOf(personIconPngOf());
