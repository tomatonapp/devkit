/**
 * The messages are written in two places: the site's end, in
 * the session controller (`@tomatonapp/session-controller/messages`), and
 * the text the generator writes for an app (`readFrontendTypes` of
 * `@tomatonapp/tomaton-app`), which a frontend is written against. The devkit
 * depends on both, so it checks here that they say the same: it generates
 * the types of Pick Up's app, and those of Lanes, an async one, and compiles
 * each with TypeScript together with the site's, and every message of the one must be a message of the other, both
 * ways. And what the session controller reads of a session and of an app is
 * what the session service and the app give.
 */
import { createRequire } from 'node:module';
import { MESSAGES_VERSION as GENERATED_VERSION, readFrontendTypes } from '@tomatonapp/tomaton-app';
import { validApp } from '@tomatonapp/tomaton-app/test';
import { type LiveSession, type LiveSessionMessage, liveSessionMessageOf, MESSAGES_VERSION, readLiveSessionMessage } from '@tomatonapp/session-controller';
import type { LiveSession as StoredLiveSession } from '@tomatonapp/session-service';
import { Effect } from 'effect';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { lanesFiles } from './async_apps.ts';

/** The site's end of the messages, as a file on disk, found by its entry. */
const SITE_MESSAGES = createRequire(import.meta.url).resolve('@tomatonapp/session-controller/messages');

/** What TypeScript says of `files` (by their names, under /frontend/), compiled strictly together with the files on disk they import. */
const diagnosticsOf = (files: Readonly<Record<string, string>>): ReadonlyArray<string> => {
	const sources = new Map(Object.entries(files).map(([name, text]) => [`/frontend/${name}`, text]));
	const options: ts.CompilerOptions = {
		strict: true,
		noEmit: true,
		target: ts.ScriptTarget.ES2022,
		module: ts.ModuleKind.ESNext,
		moduleResolution: ts.ModuleResolutionKind.Bundler,
		allowImportingTsExtensions: true,
		verbatimModuleSyntax: true,
		lib: ['lib.es2022.d.ts'],
		types: [],
		// The site's end reads what the frame sends with Effect's schemas, whose declarations name the browser's types (`URL`, `Blob`), which a frontend compiled with no DOM has not: what is checked here is the messages, not a library's declarations, as every workspace's own config has it.
		skipLibCheck: true,
	};
	const host = ts.createCompilerHost(options);
	const getSourceFile = host.getSourceFile.bind(host);
	host.getSourceFile = (name, version) => {
		const text = sources.get(name);
		return text === undefined ? getSourceFile(name, version) : ts.createSourceFile(name, text, version);
	};
	host.fileExists = (name) => sources.has(name) || ts.sys.fileExists(name);
	host.directoryExists = (name) => name === '/frontend' || ts.sys.directoryExists(name);
	host.readFile = (name) => sources.get(name) ?? ts.sys.readFile(name);
	const program = ts.createProgram([...sources.keys()], options, host);
	return ts.getPreEmitDiagnostics(program).map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
};

/** Each message of the site's end, with Pick Up's types in it, is one of the generated file's, and each of the generated file's one of the site's; and a generated message is a message the site sends with no tomaton's types in it. */
const AGREEMENT = `
import type * as App from './messages.ts';
import type { MessageToFrame, MessageToSite } from ${JSON.stringify(SITE_MESSAGES)};

type SiteToFrame = MessageToFrame<App.View, App.Info, App.TomatonAction, App.Strings>;
type FrameToSite = MessageToSite<App.TomatonAction>;

export const sentIsRead = (message: SiteToFrame): App.MessageToFrame => message;
export const readIsSent = (message: App.MessageToFrame): SiteToFrame => message;
export const frameSentIsTaken = (message: App.MessageToSite): FrameToSite => message;
export const takenIsFrameSent = (message: FrameToSite): App.MessageToSite => message;
export const anyAppIsTheSite = (message: App.MessageToFrame): MessageToFrame => message;
export const anyAppIsTaken = (message: App.MessageToSite): MessageToSite => message;
`;

/** The same, of the four messages of an async app, whose site's end is beside a sync app's. */
const ASYNC_AGREEMENT = `
import type * as App from './messages.ts';
import type { AsyncMessageToFrame, AsyncMessageToSite } from ${JSON.stringify(SITE_MESSAGES.replace(/messages\.(ts|js)$/u, 'async_messages.$1'))};

type SiteToFrame = AsyncMessageToFrame<App.View, App.Strings>;
type FrameToSite = AsyncMessageToSite<App.TomatonAction>;

export const sentIsRead = (message: SiteToFrame): App.MessageToFrame => message;
export const readIsSent = (message: App.MessageToFrame): SiteToFrame => message;
export const frameSentIsTaken = (message: App.MessageToSite): FrameToSite => message;
export const takenIsFrameSent = (message: FrameToSite): App.MessageToSite => message;
`;

describe('the two ends of the messages', () => {
	const generated = Effect.runSync(readFrontendTypes(validApp()));

	it("say the same: Pick Up's generated types and the site's, compiled together, each a message of the other", () => {
		expect(diagnosticsOf({ 'messages.ts': generated, 'agreement.ts': AGREEMENT })).toEqual([]);
	}, 60_000);

	it("say the same of an async app: Lanes's generated types and the site's", () => {
		const generatedForLanes = Effect.runSync(readFrontendTypes(lanesFiles()));
		expect(diagnosticsOf({ 'messages.ts': generatedForLanes, 'agreement.ts': ASYNC_AGREEMENT })).toEqual([]);
	}, 60_000);

	it('would tell when they did not: a field the site sends and the generated types do not have', () => {
		const shorter = generated.replace('\treadonly isSoundOn: boolean;\n', '');
		expect(diagnosticsOf({ 'messages.ts': shorter, 'agreement.ts': AGREEMENT })).not.toEqual([]);
	}, 60_000);

	it('speak one version', () => {
		expect(GENERATED_VERSION).toBe(MESSAGES_VERSION);
	});
});

describe('what the session controller reads', () => {
	it("of a session is what the session service gives: its LiveSession fits the session controller's", () => {
		const fits = (liveSession: StoredLiveSession): LiveSession => liveSession;
		expect(typeof fits).toBe('function');
	});

	it("of a room's socket is the session service's live session, with its type: what the devkit's proxy sends, the page reads as it was", () => {
		const fits = (liveSession: StoredLiveSession): LiveSessionMessage => liveSessionMessageOf(liveSession);
		const stored: StoredLiveSession = { actorIndex: 0, views: [{ scene: 0, views: [{ deckSize: 6 }] }], scene: 1, isActive: true, info: { isCurrentActor: true }, awaitedActors: [0] };
		expect(readLiveSessionMessage(JSON.stringify(fits(stored)))).toEqual({ type: 'liveSession', ...stored });
	});
});
