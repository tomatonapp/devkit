/** The devkit's pages as a test draws them: their router at an address, kept in memory, given its data by an HTTP client made up for the test, under Astryx's theme as `main.tsx` puts it, and rendered to HTML in Node with `react-dom/server` once the page's data is loaded. */
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { Effect, Layer } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';
import { renderToString } from 'react-dom/server';
import { routerOf } from '../router.tsx';

/** The origin the pages are drawn at. */
export const PAGE_ORIGIN = 'http://localhost:5181';

/** What the made-up server responds with at one path: a status and a JSON body. */
export type MadeUpResponse = { readonly status: number; readonly body: unknown };

/** An HTTP client that responds to each path of `responses` with its response, and to anything else with 404 and a message; the paths asked for are added to `asked`. */
const respondingClientOf = ({ responses, asked }: { readonly responses: Readonly<Record<string, MadeUpResponse>>; readonly asked: Array<string> }) =>
	Layer.succeed(
		HttpClient.HttpClient,
		HttpClient.make((request, url) => {
			asked.push(url.pathname);
			const response = responses[url.pathname] ?? { status: 404, body: { message: 'there is nothing here' } };
			return Effect.succeed(HttpClientResponse.fromWeb(request, Response.json(response.body, { status: response.status })));
		}),
	);

/** The page at `path`, rendered once its data is loaded from `responses`, and the paths it asked for. */
export const renderPageAt = async ({ path, responses }: { readonly path: string; readonly responses: Readonly<Record<string, MadeUpResponse>> }) => {
	const asked: Array<string> = [];
	const router = routerOf({ context: { pageOrigin: PAGE_ORIGIN, httpClientLayer: respondingClientOf({ responses, asked }) }, history: createMemoryHistory({ initialEntries: [path] }) });
	await router.load();
	return {
		html: renderToString(
			<Theme theme={neutralTheme}>
				<RouterProvider router={router} />
			</Theme>,
		),
		asked,
	};
};
