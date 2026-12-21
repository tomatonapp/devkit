/**
 * The sandbox on this computer: the devkit's second port, which serves an
 * app's frontend as the frame's page, and the pictures of its
 * description as the files they are, each read afresh on every request so
 * that an app written again shows on the next reload. It knows no user
 * session and no room: what the frame is told comes by message, from the
 * session controller.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { framePageAndCspOf, PICTURE_FILE } from '@tomatonapp/tomaton-app';
import { Effect } from 'effect';
import { type DevkitResponse, textResponseOf } from '../response.ts';

/** A file of the app as text; '' when there is none. */
const readAppText = ({ appDirectory, path }: { readonly appDirectory: string; readonly path: string }): string => {
	const file = join(appDirectory, ...path.split('/'));
	return existsSync(file) ? readFileSync(file, 'utf8') : '';
};

/** The frame's page of the app in `appDirectory`, under its policy, which only `siteOrigin` may hold; a plain response that says why when the app has no script. */
export const framePageResponseOf = Effect.fnUntraced(function* ({
	appDirectory,
	siteOrigin,
}: {
	readonly appDirectory: string;
	readonly siteOrigin: string;
}): Effect.fn.Return<DevkitResponse> {
	const script = readAppText({ appDirectory, path: 'frontend/script.js' });
	if (script === '') {
		return textResponseOf({ status: 500, text: `${join(appDirectory, 'frontend', 'script.js')} is missing: build the app again.\n` });
	}
	const styles = readAppText({ appDirectory, path: 'frontend/styles.css' });
	const { page, csp } = yield* framePageAndCspOf({ script, styles, siteOrigin });
	return {
		status: 200,
		headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' },
		body: page,
	};
});

/** The headers a picture is sent with: a PNG, never sniffed as anything else, nothing it may do if it is opened as a page, and never kept. */
const PICTURE_HEADERS = {
	'Content-Type': 'image/png',
	'X-Content-Type-Options': 'nosniff',
	'Content-Security-Policy': "default-src 'none'; sandbox",
	'Cache-Control': 'no-store',
};

/** The picture at `path` in the app in `appDirectory` (`metadata/images/lake.png`), as its bytes; 404 for a path that is no picture's, or a picture the app does not hold. */
export const pictureResponseOf = ({ appDirectory, path }: { readonly appDirectory: string; readonly path: string }): DevkitResponse<string | Uint8Array> => {
	const file = join(appDirectory, ...path.split('/'));
	if (!PICTURE_FILE.test(path) || !existsSync(file) || !statSync(file).isFile()) {
		return textResponseOf({ status: 404, text: 'Not found' });
	}
	return { status: 200, headers: PICTURE_HEADERS, body: readFileSync(file) };
};
