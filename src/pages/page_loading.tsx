/**
 * What every route of the pages shares (`routes/`).
 *
 * It is a file of its own, and not the router's (`router.tsx`): the route
 * tree imports the route files, and the router imports the tree, so a route
 * file that imported the router would go round in a circle.
 */
import { type ErrorComponentProps, Link } from '@tanstack/react-router';
import { Effect, type Layer } from 'effect';
import type { HttpClient } from 'effect/http';
import type { ReactNode } from 'react';
import type { PageDataRefused } from './page_data_request.ts';

/** What every route is given: the page's origin, which its requests and sockets go to, and the HTTP client its requests go by, the browser's on the page and one made up in the tests. */
export type RouterContext = {
	readonly pageOrigin: string;
	readonly httpClientLayer: Layer.Layer<HttpClient.HttpClient>;
};

/** A route's page's data, or why it has none, in words, which the route shows in place of the page. */
export type PageLoaded<PageData> = { readonly data: PageData } | { readonly message: string };

/** The data `request` gives, by the HTTP client of `context`, or why it gives none. It never throws: a page that cannot be shown is a page that says why, and nothing the console reports as an error. */
export const loadPageData = <PageData,>({
	request,
	context,
}: {
	readonly request: Effect.Effect<PageData, PageDataRefused, HttpClient.HttpClient>;
	readonly context: RouterContext;
}): Promise<PageLoaded<PageData>> =>
	Effect.runPromise(
		request.pipe(
			Effect.provide(context.httpClientLayer),
			Effect.match({ onSuccess: (data): PageLoaded<PageData> => ({ data }), onFailure: ({ message }): PageLoaded<PageData> => ({ message }) }),
		),
	);

/** A page that says why there is nothing to show here, with a link back to the rooms. */
export const NoPage = ({ message }: { readonly message: string }): ReactNode => (
	<main className="no-room">
		<p>{`${message}.`}</p>
		<p>
			<Link to="/">All rooms</Link>
		</p>
	</main>
);

/** What a route shows when something it did failed: a page that says what. */
export const PageFailed = ({ error }: ErrorComponentProps): ReactNode => <NoPage message={error instanceof Error ? error.message : String(error)} />;
