/** What the commands of a session have alike, whichever type its app is of: what `tomaton:start` is asked and the first line it prints, and the two failures that are the commands' own. */
import type { SessionFailure } from '@tomatonapp/session-service';
import { Data } from 'effect';
import type { Artifact, GivenActor } from '../artifacts/artifacts.ts';

/** What `tomaton:start` was asked; `config`, the app's, is `undefined` for its defaults, `rootSeeds` is `undefined` for root seeds drawn at random, and `sessionSeconds` where no length was typed. */
export interface StartAsked {
	readonly appDirectory: string;
	readonly config: unknown;
	readonly actors: ReadonlyArray<GivenActor>;
	readonly rootSeeds: ReadonlyArray<number> | undefined;
	readonly artifactDirectory: string;
	readonly sessionSeconds: number | undefined;
}

/** The session failed, which ended it: why. What was applied before it is kept. */
export class SessionFailed extends Data.TaggedError('SessionFailed')<{ readonly failure: SessionFailure }> {}

/** A command was understood, and is not for the app or the room it was given: why, in words. */
export class CommandRefused extends Data.TaggedError('CommandRefused')<{ readonly message: string }> {}

/** The first line `tomaton:start` prints: the app, the actors, the room and where its artifact is kept. It says whether the root seeds were given or drawn at random, and never the seeds themselves, which a person taking part must not see. */
export const headlineOf = ({ names, rootSeeds, artifact }: { readonly names: ReadonlyArray<string>; readonly rootSeeds: ReadonlyArray<number> | undefined; readonly artifact: Artifact }): string =>
	`${artifact.appId}: ${names.join(', ')}, ${rootSeeds === undefined ? 'root seeds drawn at random' : 'root seeds given'}, room ${artifact.roomId}, kept in ${artifact.directory}`;
