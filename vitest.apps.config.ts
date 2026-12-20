/**
 * The apps' tests (`npm run tomaton-apps:test`): every test under
 * `tomaton-apps/` and `example-apps/`, none of which the devkit's own tests
 * (`vitest.config.ts`) run; with no app there yet, none, which passes. An
 * app's test imports the devkit's entries by the package's own name
 * (`@tomatonapp/devkit/session-in-database`), which is resolved from this
 * folder's `package.json` to what the devkit's build wrote, and the other
 * packages from `node_modules`, each from its build.
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: { include: ['{tomaton-apps,example-apps}/**/*.{test,spec}.?(c|m)[jt]s?(x)'], passWithNoTests: true },
});
