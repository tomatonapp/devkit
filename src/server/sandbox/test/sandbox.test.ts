/** The sandbox: the frame's page of the app's frontend, under the frame's policy, which names the page's own script and is held by the devkit's pages alone, and the pictures of its description. */
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Effect } from 'effect';
import { afterAll, describe, expect, it } from 'vitest';
import { ECHOING_FRONTEND, scriptHashOf, writePickUp } from '../../../test/test_app.ts';
import { framePageResponseOf, pictureResponseOf } from '../sandbox.ts';

const pickUpApp = writePickUp('sandbox');
afterAll(pickUpApp.remove);
const SITE = 'http://localhost:5181';

describe('framePageResponseOf', () => {
	it("is the app's frontend in one page, under the frame's policy, which allows the page's own script alone and which only the site may hold", async () => {
		const response = await Effect.runPromise(framePageResponseOf({ appDirectory: pickUpApp.appDirectory, siteOrigin: SITE }));
		const csp = response.headers['Content-Security-Policy'] ?? '';
		expect(response.status).toBe(200);
		expect(csp).toContain(`; script-src 'sha256-${scriptHashOf(response.body)}'; `);
		expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/u);
		expect(csp.endsWith(`; webrtc 'block'; frame-ancestors ${SITE}`)).toBe(true);
		expect(response.headers['Cache-Control']).toBe('no-store');
		expect(response.body).toContain(`\n${ECHOING_FRONTEND}</script>`);
		expect(response.body).toContain('<style>body { margin: 0; }\n</style>');
	});

	it('says so when the app has no script', async () => {
		const broken = writePickUp('sandbox-broken');
		rmSync(join(broken.appDirectory, 'frontend', 'script.js'));
		const response = await Effect.runPromise(framePageResponseOf({ appDirectory: broken.appDirectory, siteOrigin: SITE }));
		expect([response.status, response.body.includes('build the app again')]).toEqual([500, true]);
		broken.remove();
	});
});

describe('pictureResponseOf', () => {
	it('is the picture, as its bytes, a PNG under a policy that lets it do nothing, never sniffed and never kept', () => {
		const response = pictureResponseOf({ appDirectory: pickUpApp.appDirectory, path: 'metadata/images/table.png' });
		expect([response.status, response.headers]).toEqual([
			200,
			{ 'Content-Type': 'image/png', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'no-store' },
		]);
		expect(response.body).toEqual(readFileSync(join(pickUpApp.appDirectory, 'metadata', 'images', 'table.png')));
	});

	it("is 404 for a path that is no picture's, though the app holds the file", () => {
		for (const path of ['metadata/app-icon.png', 'metadata/agent-icons/0.png', 'metadata/images/../app-icon.png', 'metadata/en/description.md', 'frontend/script.js']) {
			expect(pictureResponseOf({ appDirectory: pickUpApp.appDirectory, path }).status, path).toBe(404);
		}
	});

	it('is 404 for a picture the app does not hold', () => {
		expect(pictureResponseOf({ appDirectory: pickUpApp.appDirectory, path: 'metadata/images/lake.png' })).toMatchObject({ status: 404, body: 'Not found' });
	});
});
