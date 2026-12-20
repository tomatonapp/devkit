/** A response of the devkit's as data, and what Effect's HTTP server writes for it: the headers as they are given, the `Content-Type` included. */
import { describe, expect, it } from 'vitest';
import { emptyResponseOf, jsonResponseOf, responseOf, textResponseOf } from '../response.ts';

describe('jsonResponseOf', () => {
	it('is the body as JSON, never kept nor sniffed', () => {
		expect(jsonResponseOf({ status: 400, body: { message: 'no' } })).toEqual({
			status: 400,
			headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
			body: '{"message":"no"}',
		});
	});
});

describe('textResponseOf', () => {
	it('is the text as plain text', () => {
		const response = textResponseOf({ status: 404, text: 'Not found' });
		expect([response.status, response.headers['Content-Type'], response.body]).toEqual([404, 'text/plain; charset=utf-8', 'Not found']);
	});
});

describe('responseOf', () => {
	it('keeps the status, every header as given, and the body', () => {
		const response = responseOf({ status: 201, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'" }, body: '<p>hi</p>' });
		expect([response.status, response.headers['content-type'], response.headers['content-security-policy'], response.body._tag]).toEqual([201, 'text/html; charset=utf-8', "default-src 'none'", 'Uint8Array']);
	});

	it("writes a file's bytes as they are, with the type its headers give", () => {
		const response = responseOf({ status: 200, headers: { 'Content-Type': 'image/png' }, body: new Uint8Array([137, 80, 78, 71]) });
		expect([response.status, response.headers['content-type'], response.body._tag]).toEqual([200, 'image/png', 'Uint8Array']);
		expect(response.body._tag === 'Uint8Array' ? [...response.body.body] : []).toEqual([137, 80, 78, 71]);
	});

	it('writes no body for a response that has none', () => {
		const response = responseOf(emptyResponseOf(204));
		expect([response.status, response.headers['cache-control'], response.body._tag]).toEqual([204, 'no-store', 'Empty']);
	});
});
