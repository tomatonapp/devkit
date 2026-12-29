/** The seeds of the tests' sessions, by one number: as the root seeds they are cut from, and as the last line of a record. */
import { type SessionRecord, type Seeds, seedsOf } from '@tomatonapp/session-service';

/** The root seeds `seeds` are cut from, in order. */
export const rootSeedsOf = ({ sessionSeed, orderSeed, actorSeeds }: Seeds): ReadonlyArray<number> => [...sessionSeed, ...orderSeed, ...actorSeeds.flat()];

/** The root seeds of the seeds `seedsOf` makes from `seed` for `actorCount` actors. */
export const rootSeedsFrom = ({ seed, actorCount }: { readonly seed: number; readonly actorCount: number }): ReadonlyArray<number> => rootSeedsOf(seedsOf({ seed, actorCount }));

/** The line a record ends with once its session is over, of a session of `actorCount` actors with the seeds `seedsOf` makes from `seed`. */
export const secretLineFrom = ({ seed, actorCount }: { readonly seed: number; readonly actorCount: number }): SessionRecord[number] => ({ type: 'secret', ...seedsOf({ seed, actorCount }) });
