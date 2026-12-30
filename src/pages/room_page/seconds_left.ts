/**
 * How much of an async room's session is left, in whole seconds, counted on
 * the page's own clock from the latest view: a room sends nothing while the
 * view is as it was, and the session goes on all the same.
 */
import { useEffect, useState } from 'react';

/** How often the page looks at its clock while a session goes on, in milliseconds: often enough that no second is said late by more than a person sees. */
const LOOK_AGAIN_MILLISECONDS = 100;

/** The session's time as the room last told it, and its length, in milliseconds. */
type SessionTime = { readonly elapsedMilliseconds: number; readonly sessionMilliseconds: number };

/** The whole seconds left of a session whose time was `elapsedMilliseconds` when it was told, `millisecondsSinceTold` ago: 1 through its last second, and 0 once its length has passed. */
export const secondsLeftOf = ({ elapsedMilliseconds, sessionMilliseconds, millisecondsSinceTold }: SessionTime & { readonly millisecondsSinceTold: number }): number =>
	Math.ceil(Math.max(0, sessionMilliseconds - elapsedMilliseconds - millisecondsSinceTold) / 1_000);

/** The whole seconds left of the session, which go down while it goes on (`isGoingOn`), and stand as they were told otherwise; undefined before the room has told its time. */
export const useSecondsLeft = ({
	elapsedMilliseconds,
	sessionMilliseconds,
	isGoingOn,
}: { readonly [Key in keyof SessionTime]: number | undefined } & { readonly isGoingOn: boolean }): number | undefined => {
	const [secondsLeft, setSecondsLeft] = useState<number>();
	useEffect(() => {
		if (elapsedMilliseconds === undefined || sessionMilliseconds === undefined) {
			return undefined;
		}
		const toldAt = performance.now();
		const look = (): void => setSecondsLeft(secondsLeftOf({ elapsedMilliseconds, sessionMilliseconds, millisecondsSinceTold: isGoingOn ? performance.now() - toldAt : 0 }));
		look();
		if (!isGoingOn) {
			return undefined;
		}
		const timer = setInterval(look, LOOK_AGAIN_MILLISECONDS);
		return () => clearInterval(timer);
	}, [elapsedMilliseconds, sessionMilliseconds, isGoingOn]);
	return secondsLeft;
};
