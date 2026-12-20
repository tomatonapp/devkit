#!/usr/bin/env node
/**
 * `tomaton-continue`: sends a person's action for the scene the session of a
 * room is at, and proceeds it. `session_cli.ts` says how it is used.
 */
import { runSessionCommand } from './session_cli.ts';

await runSessionCommand({ command: 'continue', words: process.argv.slice(2) });
