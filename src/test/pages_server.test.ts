/**
 * The first port: Vite's dev server over the devkit's pages, on a free port
 * of this computer, passing `/api/` on to a small server of the test's own,
 * which says what it was asked; and the pages' policy it sends, with every
 * page sent whole. Then the same of Vite serving built pages as files, as an
 * installed devkit does, from pages the test writes.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ASTRYX_FOLDERS } from '../../vite.config.ts';
import { type PagesServer, pageHeadersOf, pagePolicyOf, startBuiltPages, startPagesServer } from '../pages_server.ts';
import { isLinkedPackage } from './linked_packages.ts';

const SANDBOX_ORIGIN = 'http://localhost:5999';

/** How a page imports the session controller: from its sources where it is linked, and from Vite's bundle of its build where it is installed. */
const SESSION_CONTROLLER_IMPORT = isLinkedPackage('@tomatonapp/session-controller')
	? /from "\/@fs\/[^"]*\/session-controller\/src\/index\.ts"/u
	: /from "\/@fs\/[^"]*\/node_modules\/\.vite\/deps\/@tomatonapp_session-controller\.js\?v=[^"]*"/u;

/** A server on a free port of this computer that responds to every request with what it was asked, as JSON, and gives its origin. */
const startEchoingServer = (): Promise<{ readonly server: Server; readonly origin: string }> =>
	new Promise((resolveStarted) => {
		const server = createServer((request, response) => {
			response.writeHead(200, { 'Content-Type': 'application/json' });
			response.end(JSON.stringify({ method: request.method, url: request.url, origin: request.headers.origin }));
		});
		server.listen(0, 'localhost', () => {
			const address = server.address();
			resolveStarted({ server, origin: `http://localhost:${typeof address === 'object' && address !== null ? address.port : 0}` });
		});
	});

/** Whether a socket of Vite's opens at `address`: Vite's ping, which it takes without its token. */
const isSocketOpening = (address: string): Promise<boolean> =>
	new Promise((resolveOpening) => {
		const socket = new WebSocket(address, 'vite-ping');
		socket.addEventListener('open', () => {
			socket.close();
			resolveOpening(true);
		});
		socket.addEventListener('error', () => resolveOpening(false));
	});

describe('pagePolicyOf', () => {
	it("lets a page connect to its own origin alone, hold the sandbox in its frame, load its own fonts, the pictures written into it and the sandbox's, and run no script written into it", () => {
		const policy = pagePolicyOf('http://localhost:5182');
		expect(policy).toContain("connect-src 'self';");
		expect(policy).toContain('frame-src http://localhost:5182;');
		expect(policy).toContain('img-src data: http://localhost:5182;');
		expect(policy).toContain("script-src 'self';");
		expect(policy).toContain("font-src 'self';");
	});
});

describe('pageHeadersOf', () => {
	it('is the policy, and nothing sniffed', () => {
		expect(pageHeadersOf('http://localhost:5182')).toEqual({ 'Content-Security-Policy': pagePolicyOf('http://localhost:5182'), 'X-Content-Type-Options': 'nosniff' });
	});
});

describe('startPagesServer', () => {
	let echoing: { readonly server: Server; readonly origin: string };
	let pages: PagesServer;
	beforeAll(async () => {
		echoing = await startEchoingServer();
		pages = await startPagesServer({ port: 0, apiOrigin: echoing.origin, sandboxOrigin: SANDBOX_ORIGIN });
	}, 60_000);
	afterAll(async () => {
		await pages.close();
		echoing.server.close();
	});

	it('serves the pages from their sources, which reload when edited, here', () => {
		expect(pages.reloadsWhenEdited).toBe(true);
	});

	/** What the pages' port responds with at `path`: the status, the headers and the text. */
	const ask = async ({ path, headers }: { readonly path: string; readonly headers?: Record<string, string> }) => {
		const response = await fetch(`${pages.origin}${path}`, { headers });
		return { status: response.status, headers: response.headers, text: await response.text() };
	};

	it('serves index.html at / and at a room\'s address, with the pages and Vite\'s client, under the pages\' policy', async () => {
		for (const path of ['/', '/pick-up/room/r1?actor=0']) {
			const { status, headers, text } = await ask({ path });
			expect([status, headers.get('content-security-policy'), headers.get('x-content-type-options')], path).toEqual([200, pagePolicyOf(SANDBOX_ORIGIN), 'nosniff']);
			expect(text).toContain('<div id="pages"></div>');
			expect(text).toContain('<script type="module" src="/@vite/client"></script>');
			expect(text).toContain('<script type="module" src="/main.tsx"></script>');
		}
	});

	it('sends a page whole, under the policy, also to a browser that kept a copy of it, and 304 for a script it kept', async () => {
		const page = '/pick-up/room/r1?actor=0';
		const kept = await ask({ path: page });
		const again = await ask({ path: page, headers: { 'Sec-Fetch-Dest': 'document', 'If-None-Match': kept.headers.get('etag') ?? '' } });
		expect([again.status, again.headers.get('content-security-policy')]).toEqual([200, pagePolicyOf(SANDBOX_ORIGIN)]);
		const script = await ask({ path: '/main.tsx' });
		expect((await ask({ path: '/main.tsx', headers: { 'Sec-Fetch-Dest': 'script', 'If-None-Match': script.headers.get('etag') ?? '' } })).status).toBe(304);
	}, 60_000);

	it('turns the pages and each page into what a browser runs, as each is asked for, with the styles they import', async () => {
		const main = await ask({ path: '/main.tsx' });
		expect([main.status, main.headers.get('content-type'), main.headers.get('x-content-type-options')]).toEqual([200, 'text/javascript', 'nosniff']);
		expect(main.text).toMatch(/import "\/@fs\/[^"]*\/@astryxdesign\/core\/dist\/astryx\.css"/u);
		expect(main.text).toContain('import "/page.css"');
		expect(main.text).toContain('/router.tsx');
		expect((await ask({ path: '/routes/index.tsx' })).text).toContain('/room_list/room_list_view.tsx');
		expect((await ask({ path: '/room_list/room_list_view.tsx' })).text).toContain('import "/room_list/room_list.css"');
		const roomPage = (await ask({ path: '/room_page/room_page_view.tsx' })).text;
		expect(roomPage).toContain('import "/room_page/room_page.css"');
		expect(roomPage).toMatch(/from "\/@fs\/[^"]*\/devkit\/src\/shared\/api_addresses\.ts"/u);
		expect(roomPage).toMatch(SESSION_CONTROLLER_IMPORT);
		const look = await ask({ path: '/page.css', headers: { Accept: 'text/css,*/*;q=0.1' } });
		expect([look.headers.get('content-type'), look.text]).toEqual(['text/css', expect.stringContaining('--color-background-body')]);
	}, 60_000);

	it("serves no file but the pages', what they share with the server, the session controller's, and Astryx's and its theme's", async () => {
		const devkit = new URL('../../', import.meta.url).pathname;
		const fileOfModule = createRequire(import.meta.url).resolve;
		const [astryxFolder, astryxThemeFolder] = ASTRYX_FOLDERS;
		for (const path of [`/@fs${devkit}package.json`, `/@fs${devkit}README.md`, `/@fs${fileOfModule('@tomatonapp/tomaton-app')}`, `/@fs${fileOfModule('effect/package.json')}`, '/@fs/etc/hostname']) {
			expect((await ask({ path })).status, path).toBe(403);
		}
		for (const path of [
			`/@fs${fileOfModule('@tomatonapp/session-controller')}`,
			`/@fs${devkit}src/shared/api_addresses.ts`,
			`/@fs${astryxFolder}/dist/astryx.css`,
			`/@fs${astryxThemeFolder}/fonts/figtree-latin-400-normal.woff2`,
		]) {
			expect((await ask({ path })).status, path).toBe(200);
		}
	});

	it("refuses the server's sources, the artifacts' and the command line's", async () => {
		const devkit = new URL('../../', import.meta.url).pathname;
		for (const path of [`/@fs${devkit}src/server/server.ts`, `/@fs${devkit}src/artifacts/artifacts.ts`, `/@fs${devkit}src/cli/devkit.ts`, `/@fs${devkit}vite.config.ts`]) {
			expect((await ask({ path })).status, path).toBe(403);
		}
	});

	it('passes every address under /api/ on, as it came, with the page\'s Origin, and its response back as it was given', async () => {
		const { status, headers, text } = await ask({ path: '/api/rooms/r1/view?actor=0', headers: { Origin: pages.origin } });
		expect([status, JSON.parse(text)]).toEqual([200, { method: 'GET', url: '/api/rooms/r1/view?actor=0', origin: pages.origin }]);
		expect(headers.get('content-security-policy')).toBeNull();
	});
});

describe("Vite's socket", () => {
	it('opens on the pages\' own port, and closes when the server stops', async () => {
		const pages = await startPagesServer({ port: 0, apiOrigin: 'http://localhost:1', sandboxOrigin: SANDBOX_ORIGIN });
		const socketAddress = `${pages.origin.replace('http', 'ws')}/`;
		expect(await isSocketOpening(socketAddress)).toBe(true);
		await pages.close();
		expect(await isSocketOpening(socketAddress)).toBe(false);
	}, 60_000);
});

describe('startPagesServer on a port in use', () => {
	it('fails, and says so', async () => {
		const pages = await startPagesServer({ port: 0, apiOrigin: 'http://localhost:1', sandboxOrigin: SANDBOX_ORIGIN });
		const port = Number(new URL(pages.origin).port);
		await expect(startPagesServer({ port, apiOrigin: 'http://localhost:1', sandboxOrigin: SANDBOX_ORIGIN })).rejects.toThrow(`Port ${port} is already in use`);
		await pages.close();
	}, 60_000);
});

/** Built pages as `vite build` writes them, in a folder of their own: `index.html`, and the script it loads. */
const writeBuiltPages = (): string => {
	const folder = mkdtempSync(join(tmpdir(), 'devkit-built-pages-'));
	mkdirSync(join(folder, 'assets'));
	writeFileSync(join(folder, 'index.html'), '<!doctype html>\n<div id="pages"></div>\n<script type="module" src="/assets/index-1.js"></script>\n');
	writeFileSync(join(folder, 'assets', 'index-1.js'), 'console.log("pages");\n');
	return folder;
};

describe('startBuiltPages', () => {
	let echoing: { readonly server: Server; readonly origin: string };
	let builtPagesDirectory: string;
	let pages: PagesServer;
	beforeAll(async () => {
		echoing = await startEchoingServer();
		builtPagesDirectory = writeBuiltPages();
		pages = await startBuiltPages({ port: 0, apiOrigin: echoing.origin, sandboxOrigin: SANDBOX_ORIGIN, builtPagesDirectory });
	});
	afterAll(async () => {
		await pages.close();
		echoing.server.close();
		rmSync(builtPagesDirectory, { recursive: true, force: true });
	});

	/** What the pages' port responds with at `path`: the status, the headers and the text. */
	const ask = async ({ path, headers }: { readonly path: string; readonly headers?: Record<string, string> }) => {
		const response = await fetch(`${pages.origin}${path}`, { headers });
		return { status: response.status, headers: response.headers, text: await response.text() };
	};

	it('says its pages do not reload when edited', () => {
		expect(pages.reloadsWhenEdited).toBe(false);
	});

	it("serves the built index.html at / and at a room's address, and the script it loads, under the pages' policy", async () => {
		for (const path of ['/', '/pick-up/room/r1?actor=0', '/assets/index-1.js']) {
			const { status, headers } = await ask({ path });
			expect([status, headers.get('content-security-policy'), headers.get('x-content-type-options')], path).toEqual([200, pagePolicyOf(SANDBOX_ORIGIN), 'nosniff']);
		}
		expect((await ask({ path: '/pick-up/room/r1?actor=0' })).text).toContain('<div id="pages"></div>');
		expect((await ask({ path: '/assets/index-1.js' })).text).toBe('console.log("pages");\n');
	});

	it('sends a page whole, under the policy, also to a browser that kept a copy of it, and 304 for a script it kept', async () => {
		for (const page of ['/', '/pick-up/room/r1?actor=0']) {
			const kept = await ask({ path: page });
			const again = await ask({ path: page, headers: { 'Sec-Fetch-Dest': 'document', 'If-None-Match': kept.headers.get('etag') ?? '' } });
			expect([again.status, again.headers.get('content-security-policy')], page).toEqual([200, pagePolicyOf(SANDBOX_ORIGIN)]);
		}
		const script = await ask({ path: '/assets/index-1.js' });
		expect((await ask({ path: '/assets/index-1.js', headers: { 'Sec-Fetch-Dest': 'script', 'If-None-Match': script.headers.get('etag') ?? '' } })).status).toBe(304);
	});

	it('serves no file outside the built pages', async () => {
		for (const path of ['/@fs/etc/hostname', '/../package.json']) {
			expect((await ask({ path })).text, path).not.toContain('"name"');
		}
	});

	it("passes every address under /api/ on, as it came, with the page's Origin, and its response back as it was given", async () => {
		const { status, headers, text } = await ask({ path: '/api/rooms/r1/view?actor=0', headers: { Origin: pages.origin } });
		expect([status, JSON.parse(text)]).toEqual([200, { method: 'GET', url: '/api/rooms/r1/view?actor=0', origin: pages.origin }]);
		expect(headers.get('content-security-policy')).toBeNull();
	});

	it('fails on a port in use, and says so', async () => {
		const port = Number(new URL(pages.origin).port);
		await expect(startBuiltPages({ port, apiOrigin: echoing.origin, sandboxOrigin: SANDBOX_ORIGIN, builtPagesDirectory })).rejects.toThrow(`Port ${port} is already in use`);
	});
});
