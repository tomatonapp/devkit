/** `tomaton:start`, run as a program: it runs its own command of `session_cli.ts`, whose test has the rest. */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const program = fileURLToPath(new URL('../session_start.ts', import.meta.url));

describe('tomaton:start', () => {
	it('runs its own command: with nothing typed after it, it says what that command needs, with the usage, and ends with 2', () => {
		const ran = spawnSync(process.execPath, [program], { encoding: 'utf8', env: { ...process.env, NODE_NO_WARNINGS: '1' } });
		expect([ran.status, ran.stdout, ran.stderr.split('\n')[0]]).toEqual([2, '', 'give the app\'s folder, then `person` or the number of an agent for each actor']);
		expect(ran.stderr).toContain('usage: npm run tomaton:start -- ');
	});
});
