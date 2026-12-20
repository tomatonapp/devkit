#!/usr/bin/env node
/**
 * `tomaton-view`: prints what an actor of a room, or its audience, is shown
 * and may do now. `session_cli.ts` says how
 * it is used.
 */
import { runSessionCommand } from './session_cli.ts';

await runSessionCommand({ command: 'view', words: process.argv.slice(2) });
