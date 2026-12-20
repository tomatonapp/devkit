/**
 * The sessions of the rooms the server has opened, each kept open for as
 * long as the devkit runs with the services resumed for it, so that a
 * room's app and agents are read once and not again for every action; and the
 * line each room's calls stand in, since a call held to its time pauses
 * with its transaction open, and would otherwise let another call of the
 * room in.
 */
import { Effect, Fiber, Semaphore } from 'effect';
import { type Artifact, openArtifactSession } from '../../artifacts/artifacts.ts';
import type { SessionInDatabase, TimeLimits } from '../../session_in_database.ts';

/** The line of one room: the one permit its calls take in turn, and how many of its calls are in it, the one that runs among them. */
type RoomLine = {
	readonly permit: Semaphore.Semaphore;
	calls: number;
};

export class OpenSessions {
	/** Each open session, by the directory of its artifact. */
	readonly #sessions = new Map<string, SessionInDatabase>();
	/** The line of each room that has a call in it, by room id; a room with none has no line. */
	readonly #lines = new Map<string, RoomLine>();
	/** What each session opened or started here is held to; none for as long as an advance takes. */
	readonly timeLimits: TimeLimits | undefined;

	constructor(timeLimits?: TimeLimits) {
		this.timeLimits = timeLimits;
	}

	/** The session of `artifact`, opened the first time it is asked for, held to the time limits the server was given. */
	sessionOf(artifact: Artifact): ReturnType<typeof openArtifactSession> {
		const held = this.#sessions.get(artifact.directory);
		if (held !== undefined) {
			return Effect.succeed(held);
		}
		return openArtifactSession({ artifact, timeLimits: this.timeLimits }).pipe(
			Effect.tap((session) =>
				Effect.sync(() => {
					this.#sessions.set(artifact.directory, session);
				}),
			),
		);
	}

	/** Adds `session`, just started in `artifact`, as its open session. */
	add({ artifact, session }: { readonly artifact: Artifact; readonly session: SessionInDatabase }): void {
		this.#sessions.set(artifact.directory, session);
	}

	/**
	 * Runs `effect`, a call of the room `roomId`, once every call of the room
	 * that came before it has ended, and before any that comes after it, so
	 * that no other call of the room runs while it pauses. It runs on a fiber
	 * of its own, to its end even when whoever waits for it goes away, so a
	 * call never stops between two of its writes, or between a write and its
	 * telling. A call in line never asks for the same room's line again.
	 */
	inLine<A, E>({ roomId, effect }: { readonly roomId: string; readonly effect: Effect.Effect<A, E> }): Effect.Effect<A, E> {
		const call = Effect.suspend(() => {
			const line = this.#join(roomId);
			return line.permit.withPermits(1)(effect).pipe(Effect.ensuring(Effect.sync(() => this.#leave({ roomId, line }))));
		});
		return Effect.forkDetach(call).pipe(Effect.flatMap(Fiber.join));
	}

	/** The line of `roomId`, made when it has none, with one more call in it. */
	#join(roomId: string): RoomLine {
		const line = this.#lines.get(roomId) ?? { permit: Semaphore.makeUnsafe(1), calls: 0 };
		line.calls += 1;
		this.#lines.set(roomId, line);
		return line;
	}

	/** One call fewer in the line of `roomId`, which goes once it has none. */
	#leave({ roomId, line }: { readonly roomId: string; readonly line: RoomLine }): void {
		line.calls -= 1;
		if (line.calls === 0 && this.#lines.get(roomId) === line) {
			this.#lines.delete(roomId);
		}
	}
}
