/**
 * Every relative link of the devkit's Markdown leads to a file of a clone,
 * so that a guide sends its reader to nothing that is missing there. The
 * devkit is cloned, not installed: a clone holds every file git keeps, and
 * none of the folders and files `.gitignore` names, which are built,
 * installed or made in the clone.
 */
import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const DEVKIT_FOLDER = fileURLToPath(new URL('../..', import.meta.url));

/** What `.gitignore` names, each as its path from the devkit's folder. */
const IGNORED: ReadonlyArray<string> = readFileSync(join(DEVKIT_FOLDER, '.gitignore'), 'utf8')
	.split('\n')
	.map((line) => line.trim().replace(/^\/|\/$/gu, ''))
	.filter((line) => line !== '' && !line.startsWith('#'));

/** Whether a clone holds `path`, a file or a folder of the devkit: it is none that `.gitignore` names, nor inside one. */
const isInClone = (path: string): boolean => !IGNORED.some((ignored) => path === ignored || path.startsWith(`${ignored}/`));

/** The devkit's Markdown files, by their paths from its folder. */
const MARKDOWN = globSync('**/*.md', { cwd: DEVKIT_FOLDER, exclude: IGNORED }).sort();

/** `markdown` without its code, fenced or inline, where a link is only shown. */
const withoutCode = (markdown: string): string => markdown.replace(/^```[\s\S]*?^```/gmu, '').replace(/`[^`\n]*`/gu, '');

/** The path from the devkit's folder each relative link of the Markdown file `file` leads to; a link with a scheme, or to a heading of the same file, is left out. */
const relativeLinkTargetsOf = (file: string): ReadonlyArray<string> =>
	[...withoutCode(readFileSync(join(DEVKIT_FOLDER, file), 'utf8')).matchAll(/\]\(([^)\s]+)\)/gu)]
		.map((found) => found[1] ?? '')
		.filter((link) => !/^[a-z][a-z0-9+.-]*:/iu.test(link) && !link.startsWith('#'))
		.map((link) => normalize(join(dirname(file), link.split('#')[0] ?? '')).replace(/\/$/u, ''));

describe("the devkit's Markdown", () => {
	it('is its README, its security policy and the READMEs of src/', () => {
		expect(MARKDOWN).toEqual(['README.md', 'SECURITY.md', 'src/artifacts/README.md', 'src/pages/README.md', 'src/server/proxy/README.md']);
	});

	it.each(MARKDOWN)('%s links only to files of a clone', (file) => {
		expect(relativeLinkTargetsOf(file).filter((target) => !existsSync(join(DEVKIT_FOLDER, target)) || !isInClone(target))).toEqual([]);
	});
});
