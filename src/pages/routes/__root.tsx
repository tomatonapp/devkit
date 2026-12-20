/** The root of the pages' routes: each page in its place, with Astryx's links going by the router, and, at an address no route names, a page that says there is none. Every route under it is given the router's context (`RouterContext`). */
import { LinkProvider } from '@astryxdesign/core/Link';
import { createRootRouteWithContext, Link, Outlet } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { NoPage, type RouterContext } from '../page_loading.tsx';

/** Every page, with Astryx's links going by the router. */
const DevkitPage = (): ReactNode => (
	<LinkProvider component={Link}>
		<Outlet />
	</LinkProvider>
);

export const Route = createRootRouteWithContext<RouterContext>()({
	component: DevkitPage,
	notFoundComponent: () => <NoPage message="There is no page here" />,
});
