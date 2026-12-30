/**
 * Where a room's session stands, in words, as the devkit's pages say it: on
 * the room list beside each room, and in the room page's bar. It is the
 * devkit's own: on the site, who takes part and where a session stands are
 * shown by the frame, in the app's words, and by the site's own pages.
 */

/** The name of actor `actorIndex` among `names`, or "actor <index>" for one the names do not have. */
export const nameOfActor = ({ names, actorIndex }: { readonly names: ReadonlyArray<string>; readonly actorIndex: number }): string => names[actorIndex] ?? `actor ${actorIndex}`;

/** That a session is over, in words, with each actor's score by their name. */
const resultInWords = ({ names, result }: { readonly names: ReadonlyArray<string>; readonly result: ReadonlyArray<number> }): string =>
	`Over: ${result.map((score, actorIndex) => `${nameOfActor({ names, actorIndex })} ${score}`).join(', ')}`;

/** The names of actors in words: "Ann and Bo", or "nobody". */
export const namesInWords = (names: ReadonlyArray<string>): string => {
	if (names.length <= 1) {
		return names[0] ?? 'nobody';
	}
	return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
};

/** Where a session stands, in words: over with each actor's score, failed in a scene, or the scene and whom it waits for. */
export const standingInWords = ({
	names,
	scene,
	awaitedActors,
	result,
	failed,
}: {
	readonly names: ReadonlyArray<string>;
	readonly scene: number;
	readonly awaitedActors: ReadonlyArray<number>;
	readonly result: ReadonlyArray<number> | undefined;
	readonly failed: { readonly scene: number } | undefined;
}): string => {
	if (result !== undefined) {
		return resultInWords({ names, result });
	}
	if (failed !== undefined) {
		return `Failed in scene ${failed.scene}: over, with no result`;
	}
	return `Scene ${scene}, waiting for ${namesInWords(awaitedActors.map((actorIndex) => nameOfActor({ names, actorIndex })))}`;
};

/** Where a session of an async app stands, in words: how long until it starts, how much of it is left, in whole seconds, over with each actor's score, or failed. */
export const asyncStandingInWords = ({
	names,
	countdownSeconds,
	secondsLeft,
	result,
	hasFailed,
}: {
	readonly names: ReadonlyArray<string>;
	/** The whole seconds until the first tick, until the ticks have begun. */
	readonly countdownSeconds: number | undefined;
	readonly secondsLeft: number;
	readonly result: ReadonlyArray<number> | undefined;
	readonly hasFailed: boolean;
}): string => {
	if (result !== undefined) {
		return resultInWords({ names, result });
	}
	if (hasFailed) {
		return 'The session failed: over, with no result';
	}
	return countdownSeconds === undefined ? `${secondsLeft} s left` : `Starts in ${countdownSeconds} s, and lasts ${secondsLeft} s`;
};
