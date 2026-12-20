/** The icon of a person: a small square PNG, as an agent's icon must be. */
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { PERSON_ICON, PERSON_ICON_SIZE, personIconPngOf, pngDataUrlOf } from '../person_icon.ts';

describe('personIconPngOf', () => {
	const png = Buffer.from(personIconPngOf());

	it('is a PNG of 64 by 64 pixels, red, green, blue and opacity, small enough to be an icon', () => {
		expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
		expect(png.subarray(12, 16).toString('latin1')).toBe('IHDR');
		expect([png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25]]).toEqual([PERSON_ICON_SIZE, PERSON_ICON_SIZE, 8, 6]);
		expect(png.length).toBeLessThan(16 * 1024);
	});

	it('holds a row of pixels for each line, and ends with IEND', () => {
		const dataLength = png.readUInt32BE(33);
		expect(png.subarray(37, 41).toString('latin1')).toBe('IDAT');
		expect(inflateSync(png.subarray(41, 41 + dataLength)).length).toBe(PERSON_ICON_SIZE * (1 + 4 * PERSON_ICON_SIZE));
		expect(png.subarray(-8, -4).toString('latin1')).toBe('IEND');
	});

	it('draws the figure on a disc, with nothing in the corners', () => {
		const rows = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
		const pixelAt = (x: number, y: number): ReadonlyArray<number> => [...rows.subarray(y * 257 + 1 + x * 4, y * 257 + 5 + x * 4)];
		expect(pixelAt(0, 0)[3]).toBe(0);
		expect(pixelAt(32, 24)).toEqual([0x8a, 0x90, 0xa6, 0xff]);
		expect(pixelAt(32, 4)).toEqual([0xe4, 0xe6, 0xee, 0xff]);
	});
});

describe('pngDataUrlOf', () => {
	it('gives a PNG as a data: URL', () => {
		expect(pngDataUrlOf(new Uint8Array([1, 2, 3]))).toBe('data:image/png;base64,AQID');
		expect(PERSON_ICON.startsWith('data:image/png;base64,iVBORw0KGgo')).toBe(true);
	});
});
