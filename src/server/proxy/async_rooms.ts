/**
 * The async rooms the server has opened, each held for as long as the devkit
 * runs, with the clock its session goes on by: it is counted down to, and then
 * a tick is performed every 30 ms, in the line of the room's calls
 * (`open_sessions.ts`), and told to the room's sockets.
 *
 * A session goes on whether anyone watches or not, and in this process, its
 * agents too: one that thinks for long holds up the ticks of every room here.
 */
import type { AsyncSession } from '@tomatonapp/session-controller/async-room-messages';
import { SECOND_MILLISECONDS, type TomatonAction } from '@tomatonapp/session-service';
import { Cause, Clock, Console, Effect, Fiber } from 'effect';
import { type Artifact, type AsyncArtifactStart, messageOfSessionFailure } from '../../artifacts/artifacts.ts';
import { keepFrozenAgents, openAsyncArtifactSession } from '../../artifacts/async_artifacts.ts';
import { type AsyncSessionInDatabase, type AsyncTimeLimits, performTickWithAgents, readAsyncSessionShownTo, type TickWithAgents } from '../../async_session_in_database.ts';
import type { AsyncRoomSockets } from './async_room_sockets.ts';
import type { OpenSessions } from './open_sessions.ts';
import { runTickClock } from './tick_clock.ts';
import { TickLog } from './tick_log.ts';

/** What the session of a room opened here is held to: the site's limits, so that an author meets them here first. */
export const ASYNC_TIME_LIMITS: AsyncTimeLimits = {
	/** The start is worked out before anyone waits for a tick, so it may take as long as a sync session's. */
	millisecondsForStart: 3_000,
	/** A tick that takes so long is no slow one but one that may never end: everyone has already missed the sixteen ticks after it. */
	millisecondsForTick: 500,
	/** An agent is asked four times a second at most, so one that takes longer than a second has missed the three questions after it. */
	millisecondsForAgentQuestion: 1_000,
};

/** An async room held open. */
export type AsyncRoom = {
	readonly artifact: Artifact;
	/** What its `artifact.json` says now: which agents are frozen changes. */
	start: AsyncArtifactStart;
	readonly session: AsyncSessionInDatabase;
	/** When the first tick is due, in milliseconds on this computer's clock. */
	readonly startsAt: number;
	/** Whether the ticks have begun. An action is taken only from then on. */
	hasBegun: boolean;
	readonly log: TickLog;
};

/** An async room's artifact, with what it says. */
type AsyncRoomKept = Pick<AsyncRoom, 'artifact' | 'start'>;

export class AsyncRooms {
	readonly #sessions: OpenSessions;
	readonly #sockets: AsyncRoomSockets;
	/** Each room held, by the directory of its artifact. */
	readonly #rooms = new Map<string, AsyncRoom>();
	/** The clock of each room, by room id, until its session is over. */
	readonly #clocks = new Map<string, Fiber.Fiber<void>>();
	readonly timeLimits: AsyncTimeLimits;

	constructor({ sessions, sockets, timeLimits = ASYNC_TIME_LIMITS }: { readonly sessions: OpenSessions; readonly sockets: AsyncRoomSockets; readonly timeLimits?: AsyncTimeLimits }) {
		this.#sessions = sessions;
		this.#sockets = sockets;
		this.timeLimits = timeLimits;
	}

	/** Holds the room whose session was just opened, and starts its clock: it is counted down to from now. */
	add({ artifact, start, session }: Pick<AsyncRoom, 'artifact' | 'start' | 'session'>): Effect.Effect<AsyncRoom> {
		return this.#hold({ artifact, start, session, countdownSeconds: start.countdownSeconds });
	}

	/** The room of `artifact`, opened the first time it is asked for since the devkit started: a session that was going on then goes on from the last second kept, at once. Called in the room's line. */
	roomOf({ artifact, start }: AsyncRoomKept) {
		const held = this.#rooms.get(artifact.directory);
		return held !== undefined
			? Effect.succeed(held)
			: openAsyncArtifactSession({ artifact, start, timeLimits: this.timeLimits }).pipe(Effect.flatMap((session) => this.#hold({ artifact, start, session, countdownSeconds: 0 })));
	}

	/** How the session of `room` stands for the actor at `actorIndex` or the audience, with how long it is until its first tick. */
	readSession({ room, actorIndex }: { readonly room: AsyncRoom; readonly actorIndex: number }) {
		return Effect.gen(function* () {
			const shown = yield* readAsyncSessionShownTo({ service: room.session.service, actorIndex });
			const millisecondsUntilStart = room.hasBegun ? 0 : Math.max(0, Math.ceil(room.startsAt - (yield* Clock.currentTimeMillis)));
			const asyncSession: AsyncSession = { ...shown, millisecondsUntilStart };
			return asyncSession;
		});
	}

	/** Submits `action`, which the socket of `actorIndex` sent, for the next tick. It is dropped when it is not a person's (the audience's, an agent's actor's), before the ticks have begun, once the session is over, and when it is none of the app's. */
	takeAction({ room, actorIndex, action }: { readonly room: AsyncRoom; readonly actorIndex: number; readonly action: TomatonAction }): Effect.Effect<void> {
		return this.#sessions.inLine({
			roomId: room.artifact.roomId,
			effect: Effect.suspend(() => (room.hasBegun && room.start.actors[actorIndex]?.type === 'person' ? Effect.ignore(room.session.service.submit({ actorIndex, action })) : Effect.void)),
		});
	}

	/** Stops the clock of every room, once the tick it is performing has ended. */
	close(): Effect.Effect<void> {
		return Effect.forEach(
			[...this.#clocks],
			([roomId, clock]) => Fiber.interrupt(clock).pipe(Effect.andThen(this.#sessions.inLine({ roomId, effect: Effect.void }))),
			{ discard: true },
		);
	}

	/** Holds a room whose session is open, and starts its clock, unless the session is over. */
	#hold({ countdownSeconds, ...opened }: Pick<AsyncRoom, 'artifact' | 'start' | 'session'> & { readonly countdownSeconds: number }): Effect.Effect<AsyncRoom> {
		const rooms = this;
		return Effect.gen(function* () {
			const { roomId, directory } = opened.artifact;
			const millisecondsUntilStart = countdownSeconds * SECOND_MILLISECONDS;
			const { isOver } = yield* opened.session.service.readStanding();
			const room: AsyncRoom = {
				...opened,
				startsAt: (yield* Clock.currentTimeMillis) + millisecondsUntilStart,
				hasBegun: isOver,
				log: new TickLog({ roomId, millisecondsForAgentQuestion: rooms.timeLimits.millisecondsForAgentQuestion }),
			};
			rooms.#rooms.set(directory, room);
			if (!isOver) {
				yield* rooms.#startClock({ room, millisecondsUntilStart });
			}
			return room;
		});
	}

	/** Starts the clock of `room`, on a fiber of its own. What a tick dies with is printed, and ends the clock. */
	#startClock({ room, millisecondsUntilStart }: { readonly room: AsyncRoom; readonly millisecondsUntilStart: number }): Effect.Effect<void> {
		const { roomId } = room.artifact;
		const performTick = this.#sessions.inLine({ roomId, effect: this.#performTick(room) });
		return runTickClock({ millisecondsUntilStart, performTick }).pipe(
			Effect.catchCause((cause) => (Cause.hasInterruptsOnly(cause) ? Effect.interrupt : Console.error(`room ${roomId}: its clock stopped\n${Cause.pretty(cause)}`))),
			Effect.ensuring(Effect.sync(() => this.#clocks.delete(roomId))),
			Effect.forkDetach,
			Effect.map((clock) => {
				this.#clocks.set(roomId, clock);
			}),
		);
	}

	/** Performs a tick of `room` with its agents, tells its sockets, keeps the agents it froze and prints what is worth saying of it. Gives whether the session is over. In the room's line. */
	#performTick(room: AsyncRoom) {
		const rooms = this;
		return Effect.gen(function* () {
			if (!room.hasBegun) {
				room.hasBegun = true;
				yield* rooms.#tellSessions(room);
			}
			const tickWithAgents = yield* performTickWithAgents(room.session);
			const { tickReport } = tickWithAgents;
			yield* rooms.#keepFrozenAgents({ room, tickWithAgents });
			yield* rooms.#printLines(room.log.linesAfter(tickWithAgents));
			rooms.#sockets.tellViews({ roomId: room.artifact.roomId, tickReport });
			if (tickReport.isOver) {
				yield* rooms.#tellSessions(room);
				yield* rooms.#printLines([room.log.lastLine(yield* rooms.#readEnding(room))]);
			}
			return tickReport.isOver;
		});
	}

	/** Tells each socket of `room` how the session stands for its viewer. */
	#tellSessions(room: AsyncRoom) {
		const { roomId } = room.artifact;
		return Effect.forEach(this.#sockets.viewersOf(roomId), (actorIndex) => this.readSession({ room, actorIndex })).pipe(Effect.map((asyncSessions) => this.#sockets.tellSessions({ roomId, asyncSessions })));
	}

	/** Keeps, in the room's artifact, the agents that failed at the tick, if any did. */
	#keepFrozenAgents({ room, tickWithAgents: { agentAnswers } }: { readonly room: AsyncRoom; readonly tickWithAgents: TickWithAgents }) {
		const frozenAgents = agentAnswers.flatMap(({ failure }) => (failure === undefined ? [] : [failure]));
		return frozenAgents.length === 0
			? Effect.void
			: keepFrozenAgents({ artifact: room.artifact, start: room.start, frozenAgents }).pipe(
					Effect.map((start) => {
						room.start = start;
					}),
				);
	}

	/** How the session of `room`, which is over, ended, in words, with why where it failed, which no page is told. */
	#readEnding({ session: { service } }: AsyncRoom): Effect.Effect<string> {
		return service.readFailure().pipe(Effect.map((failure) => (failure === undefined ? 'over' : `the session failed, since ${messageOfSessionFailure(failure)}`)));
	}

	/** Prints `lines`, each on a line of its own. */
	#printLines(lines: ReadonlyArray<string>): Effect.Effect<void> {
		return Effect.forEach(lines, (line) => Console.log(line), { discard: true });
	}
}
