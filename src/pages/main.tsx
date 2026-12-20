/** The devkit's pages as `index.html` loads them at the address of each page: Astryx's look under its neutral theme, as the site's, then the devkit's own, and the router, given the page's origin and the browser's `fetch` for its requests. */
import '@astryxdesign/theme-neutral/fonts.css';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import './page.css';
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { RouterProvider } from '@tanstack/react-router';
import { FetchHttpClient } from 'effect/http';
import { createRoot } from 'react-dom/client';
import { routerOf } from './router.tsx';

/** The id of the element of `index.html` the pages are put in. */
const PAGES_ELEMENT_ID = 'pages';

const router = routerOf({ context: { pageOrigin: window.location.origin, httpClientLayer: FetchHttpClient.layer } });
createRoot(document.getElementById(PAGES_ELEMENT_ID) ?? document.body).render(
	<Theme theme={neutralTheme}>
		<RouterProvider router={router} />
	</Theme>,
);
