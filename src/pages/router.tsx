/** The pages' router (TanStack Router), on the route tree its generator writes from the files of `routes/` (`routeTree.gen.ts`). */
import { createRouter, type RouterHistory } from '@tanstack/react-router';
import type { RouterContext } from './page_loading.tsx';
import { routeTree } from './routeTree.gen.ts';

/** The devkit's router: its routes, given `context`, on the browser's address unless another history is given (`createMemoryHistory`, in the tests). */
export const routerOf = ({ context, history }: { readonly context: RouterContext; readonly history?: RouterHistory }) => createRouter({ routeTree, context, history });

declare module '@tanstack/react-router' {
	interface Register {
		router: ReturnType<typeof routerOf>;
	}
}
