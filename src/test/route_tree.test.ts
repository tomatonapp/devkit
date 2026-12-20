/**
 * The route tree (`pages/routeTree.gen.ts`) is what TanStack's generator
 * writes from the route files (`pages/routes/`), as Vite's plugin runs it
 * when the devkit starts. Here the same generator, with the same config
 * (`ROUTE_TREE` of `vite.config.ts`), is run on a file system that reads
 * the real files and writes nothing, so a route file changed without the
 * tree written again fails the test instead of the tree changing as the
 * tests run. Starting the devkit writes it again.
 */
import { open, stat } from 'node:fs/promises';
import { Generator, getConfig } from '@tanstack/router-generator';
import { describe, expect, it } from 'vitest';
import { PAGES_DIRECTORY, ROUTE_TREE } from '../../vite.config.ts';

/** What the generator would have written, by the path it would have written to. */
type WouldWrite = Array<{ readonly path: string; readonly content: string }>;

/** A file system for the generator that reads the real files, and keeps what it is asked to write in `wouldWrite` instead of writing it, failing the run there. */
const readOnlyFileSystemOf = (wouldWrite: WouldWrite) => ({
	stat: async (path: string) => {
		const found = await stat(path, { bigint: true });
		return { mtimeMs: found.mtimeMs, mode: Number(found.mode), uid: Number(found.uid), gid: Number(found.gid) };
	},
	readFile: async (path: string) => {
		const file = await open(path, 'r').catch((error: NodeJS.ErrnoException) => {
			if (error.code === 'ENOENT') {
				return 'file-not-existing' as const;
			}
			throw error;
		});
		if (file === 'file-not-existing') {
			return file;
		}
		const found = await file.stat({ bigint: true });
		const fileContent = (await file.readFile()).toString();
		await file.close();
		return { stat: { mtimeMs: found.mtimeMs }, fileContent };
	},
	writeFile: async (path: string, content: string) => {
		wouldWrite.push({ path, content });
		throw new Error('the route tree is out of date: start the devkit, whose Vite writes it again');
	},
	rename: async () => {},
	chmod: async () => {},
	chown: async () => {},
});

describe('the route tree', () => {
	it('is what the generator writes from the route files, as the devkit runs it', async () => {
		const wouldWrite: WouldWrite = [];
		const generator = new Generator({ config: getConfig(ROUTE_TREE, PAGES_DIRECTORY), root: PAGES_DIRECTORY, fs: readOnlyFileSystemOf(wouldWrite), writeRouteFiles: false });
		await generator.run().catch(() => undefined);
		expect(wouldWrite).toEqual([]);
	});
});
