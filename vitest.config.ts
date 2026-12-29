/**
 * The devkit's tests: every `test` folder under `src/`, run from this
 * folder, and nothing of the pages' Vite config (`vite.config.ts`), which is
 * given to Vite when the devkit starts. Without this file vitest would read
 * that one, and look for tests under the pages' folder alone, with the
 * generator of the route tree running before each run. The apps' tests, under
 * `tomaton-apps/` and `example-apps/`, are left alone: they run with
 * `vitest.apps.config.ts`. Where the packages are linked and Node reads them
 * from their sources, by the condition `tomatonapp-sources` of their
 * `exports`, Vitest is told the condition too, and does not read what their
 * builds wrote; where they are installed, they have no sources, and are read
 * from their builds.
 */
import { defaultServerConditions } from 'vite';
import { defineConfig } from 'vitest/config';

/** Whether Node reads the packages from their sources here. */
const READS_SOURCES = import.meta.resolve('@tomatonapp/tomaton-app').endsWith('.ts');

export default defineConfig({
	ssr: { resolve: { conditions: READS_SOURCES ? ['tomatonapp-sources', ...defaultServerConditions] : [...defaultServerConditions] } },
	test: { dir: 'src' },
});
