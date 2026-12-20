/**
 * The first port: the devkit's pages (`pages/`), served by Vite, which
 * passes every address under `/api/` on to the devkit's server, sockets
 * included, with the page's `Origin` as it came. A devkit that runs from its
 * sources, as a linked one does, has Vite's dev server serve them from their
 * sources with the config of `vite.config.ts`, and reload them when one
 * changes; an installed one, which holds what its build wrote and no
 * sources, has Vite serve the pages `vite build` wrote as files.
 *
 * Each of Vite's responses is sent under the pages' policy (`pagePolicyOf`),
 * and a page always whole; a response passed on is sent as it came back.
 */
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, mergeConfig, type Plugin, preview, type UserConfig } from 'vite';
import { API_PREFIX } from './shared/api_addresses.ts';

/** Whether this module runs from the devkit's sources, as a linked devkit does, and not from what its build wrote, as an installed one does. */
const RUNS_FROM_SOURCES = import.meta.url.endsWith('.ts');

/** The pages' Vite config, beside the sources: imported only when the devkit runs from them, since an installed devkit holds none. Its address is a value, not written in the import, so that TypeScript's build leaves the file out. */
const PAGES_CONFIG_ADDRESS = new URL('../vite.config.ts', import.meta.url).href;

/** The pages as `vite build` wrote them (`BUILT_PAGES_DIRECTORY` of `vite.config.ts`), beside this module's built file. */
const BUILT_PAGES_DIRECTORY = fileURLToPath(new URL('./built_pages/', import.meta.url));

/**
 * The policy of the devkit's pages, which are the site's side on this
 * computer: they connect to nothing but their own origin, load nothing but
 * their own scripts and styles, pictures written into the page (the
 * actors' icons) and the description's from the sandbox at `sandboxOrigin`,
 * and may hold the sandbox in a frame and nothing else, as the site's page
 * will. A message to the
 * frame can only be posted to `'*'`, so a frame that navigated elsewhere
 * would otherwise receive the next one. Styles may be written into a page,
 * since Vite puts the styles a script imports in `<style>` elements, and
 * fonts are its own, the theme's.
 */
export const pagePolicyOf = (sandboxOrigin: string): string =>
	`default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src data: ${sandboxOrigin}; frame-src ${sandboxOrigin}; connect-src 'self'; form-action 'none'; base-uri 'none'`;

/** The headers Vite sends each of its responses with: the pages' policy, and nothing sniffed. */
export const pageHeadersOf = (sandboxOrigin: string): Readonly<Record<string, string>> => ({
	'Content-Security-Policy': pagePolicyOf(sandboxOrigin),
	'X-Content-Type-Options': 'nosniff',
});

/** Whether a request is a browser's for a page: the navigation to an address of the pages, which Vite responds to with `index.html`. */
const isPageRequest = (request: IncomingMessage): boolean => request.headers['sec-fetch-dest'] === 'document';

/** Has Vite send a page whole, by telling it nothing of the copy the browser kept, so that it never responds with 304. */
const forgetKeptPage = (request: IncomingMessage, _response: ServerResponse, next: () => void): void => {
	if (isPageRequest(request)) {
		delete request.headers['if-none-match'];
	}
	next();
};

/**
 * Every page sent whole, under the policy the devkit runs with now: Vite
 * responds with 304 and no headers, so a browser that kept a page from a
 * devkit with another policy (another sandbox's port, or an older devkit)
 * would go on refusing the frame or the pictures under it.
 */
const PAGES_SENT_WHOLE: Plugin = {
	name: 'tomaton-pages-sent-whole',
	configureServer: (server) => {
		server.middlewares.use(forgetKeptPage);
	},
	configurePreviewServer: (server) => {
		server.middlewares.use(forgetKeptPage);
	},
};

/** Vite's dev server as it runs: the origin it listens at, and what stops it. */
export type PagesServer = {
	readonly origin: string;
	/** Whether the pages reload when their sources change: served from the sources, and not built. */
	readonly reloadsWhenEdited: boolean;
	readonly close: () => Promise<void>;
};

/** Where the pages are served, and where what is not theirs is passed on to: the first port of this computer (0 for any free one), the devkit's server at `apiOrigin`, and the sandbox at `sandboxOrigin`, the one origin their frame may hold. */
export type PagesServerOptions = { readonly port: number; readonly apiOrigin: string; readonly sandboxOrigin: string };

/** The origin Vite listens at, on this computer. */
const originOf = (httpServer: Pick<Server, 'address'> | null): string => {
	const address = httpServer?.address();
	return `http://localhost:${typeof address === 'object' && address !== null ? address.port : 0}`;
};

/** What Vite's server is told, served from the sources or built: the port, the pages' policy, and `/api/` passed on, sockets included. */
const servingOptionsOf = ({ port, apiOrigin, sandboxOrigin }: PagesServerOptions) => ({
	host: 'localhost',
	port,
	strictPort: true,
	headers: pageHeadersOf(sandboxOrigin),
	proxy: { [API_PREFIX]: { target: apiOrigin, ws: true } },
});

/** Starts Vite's dev server over the pages' sources, with the config of `vite.config.ts`. Fails when the port cannot be had, having stopped what it started. */
const startPagesFromSources = async (options: PagesServerOptions): Promise<PagesServer> => {
	const { default: pagesConfig }: { readonly default: UserConfig } = await import(PAGES_CONFIG_ADDRESS);
	const vite = await createServer({
		...mergeConfig(pagesConfig, { plugins: [PAGES_SENT_WHOLE], server: servingOptionsOf(options) }),
		configFile: false,
	});
	await vite.listen().catch(async (error: unknown) => {
		await vite.close();
		throw error;
	});
	return { origin: originOf(vite.httpServer), reloadsWhenEdited: true, close: () => vite.close() };
};

/** Starts Vite's server over the pages built into `builtPagesDirectory`, served as files, the page of every address of theirs being its `index.html`. Fails when the port cannot be had. */
export const startBuiltPages = async ({ builtPagesDirectory, ...options }: PagesServerOptions & { readonly builtPagesDirectory: string }): Promise<PagesServer> => {
	const vite = await preview({
		configFile: false,
		root: dirname(builtPagesDirectory),
		appType: 'spa',
		logLevel: 'warn',
		clearScreen: false,
		plugins: [PAGES_SENT_WHOLE],
		build: { outDir: builtPagesDirectory },
		preview: servingOptionsOf(options),
	});
	return { origin: originOf(vite.httpServer), reloadsWhenEdited: false, close: () => vite.close() };
};

/** Starts Vite over the devkit's pages, from their sources or built as the devkit runs, on `port`, passing every address under `/api/` on to `apiOrigin`, under the policy whose frame may hold the sandbox at `sandboxOrigin` alone, with every page sent whole. Fails when the port cannot be had, having stopped what it started. */
export const startPagesServer = (options: PagesServerOptions): Promise<PagesServer> =>
	RUNS_FROM_SOURCES ? startPagesFromSources(options) : startBuiltPages({ ...options, builtPagesDirectory: BUILT_PAGES_DIRECTORY });
