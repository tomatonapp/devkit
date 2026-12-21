/**
 * What the devkit's tests share: Pick Up's small app, the one the
 * tests of `@tomatonapp/tomaton-app` share, written into a folder of its own
 * for each test file, with a frontend that speaks the five messages, and an
 * artifact directory for its rooms; and the hash a frame's page's policy
 * names its script by.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { bytesOf, validApp } from '@tomatonapp/tomaton-app/test';

/**
 * A frontend that keeps the four rules (it listens before it says ready,
 * takes a message from the page that holds it alone, has no view change to
 * end, and says each `show` is shown, at once, since it plays nothing), echoes
 * each message it is given to that page as `test-echo`, which the site
 * ignores, and sends the action a `test-send` message names.
 */
export const ECHOING_FRONTEND = `
window.addEventListener('message', (received) => {
	if (received.source !== window.parent) {
		return;
	}
	const message = received.data;
	window.parent.postMessage({ type: 'test-echo', message }, '*');
	if (message !== null && typeof message === 'object' && message.type === 'show') {
		window.parent.postMessage({ type: 'shown', showNumber: message.showNumber }, '*');
	}
	document.body.textContent = JSON.stringify(message);
});
window.parent.postMessage({ type: 'ready', version: 1 }, '*');
`;

/** The app id the tests give Pick Up. */
export const APP_ID = 'pick-up';

/** A folder of its own for one test file, with Pick Up's app (`app`), the artifact directory its rooms are kept in (`rooms`), and where they are (`rooms/pick-up`, not made yet); and what removes it. */
export const writePickUp = (
	name: string,
): { readonly folder: string; readonly appDirectory: string; readonly artifactDirectory: string; readonly roomsDirectory: string; readonly remove: () => void } => {
	const folder = mkdtempSync(join(tmpdir(), `tomaton-devkit-${name}-`));
	const appDirectory = join(folder, 'app');
	const files = validApp();
	files.set('frontend/script.js', bytesOf(ECHOING_FRONTEND));
	for (const [path, bytes] of files) {
		const file = join(appDirectory, ...path.split('/'));
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, bytes);
	}
	return {
		folder,
		appDirectory,
		artifactDirectory: join(folder, 'rooms'),
		roomsDirectory: join(folder, 'rooms', APP_ID),
		remove: () => rmSync(folder, { recursive: true, force: true }),
	};
};

/** The SHA-256, in base64, of the text between the script tags of the frame's page `page`: the hash its policy is to name, worked out apart from the code that wrote both. */
export const scriptHashOf = (page: string): string =>
	createHash('sha256')
		.update(/<script type="module">([^]*)<\/script>/u.exec(page)?.[1] ?? '', 'utf8')
		.digest('base64');
