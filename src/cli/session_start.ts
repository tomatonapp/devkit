#!/usr/bin/env node
/**
 * `tomaton-start`: starts a session as a room and proceeds it as far as its
 * agents take it. `session_cli.ts` says how it is used.
 */
import { runSessionCommand } from './session_cli.ts';

await runSessionCommand({ command: 'start', words: process.argv.slice(2) });
