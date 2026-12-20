/**
 * A response of the devkit's, as data, so that what works a response out
 * (the proxy's addresses, the pages' data, the sandbox) can be tested
 * without a server.
 */
import { HttpServerResponse } from 'effect/http';

/** What the devkit responds to a request with: its status, its headers and its body, text unless it is a file's bytes (`Uint8Array`). */
export type DevkitResponse<Body extends string | Uint8Array = string> = {
	readonly status: number;
	readonly headers: Readonly<Record<string, string>>;
	readonly body: Body;
};

/** The headers of a response that is not a page: nothing sniffed, nothing kept. */
const UNKEPT_HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

/** A response of `body` as JSON. */
export const jsonResponseOf = ({ status, body }: { readonly status: number; readonly body: unknown }): DevkitResponse => ({
	status,
	headers: { 'Content-Type': 'application/json; charset=utf-8', ...UNKEPT_HEADERS },
	body: JSON.stringify(body),
});

/** A response of `text` as plain text. */
export const textResponseOf = ({ status, text }: { readonly status: number; readonly text: string }): DevkitResponse => ({
	status,
	headers: { 'Content-Type': 'text/plain; charset=utf-8', ...UNKEPT_HEADERS },
	body: text,
});

/** A response with no body: an action taken. */
export const emptyResponseOf = (status: number): DevkitResponse => ({ status, headers: { 'Cache-Control': 'no-store' }, body: '' });

/** What Effect's HTTP server writes for a response of the devkit's. */
export const responseOf = ({ status, headers, body }: DevkitResponse<string | Uint8Array>): HttpServerResponse.HttpServerResponse => {
	if (typeof body !== 'string') {
		return HttpServerResponse.uint8Array(body, { status, headers });
	}
	return body === '' ? HttpServerResponse.empty({ status, headers }) : HttpServerResponse.text(body, { status, headers });
};
