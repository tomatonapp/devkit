#!/usr/bin/env node
/**
 * `tomaton-record`: prints the record of a room's session so far. `session_cli.ts` says how it is used.
 */
import { runSessionCommand } from './session_cli.ts';

await runSessionCommand({ command: 'record', words: process.argv.slice(2) });
