/**
 * What the devkit prints of an async room's session, for an author to see an
 * app that is slow here before others meet it: how long the ticks and the
 * agents' answers take is kept, and each thing worth saying is said once.
 */
import { TICK_MILLISECONDS } from '@tomatonapp/session-service';
import { messageOfSessionFailure } from '../../artifacts/artifacts.ts';
import type { AgentAnswer, TickWithAgents } from '../../async_session_in_database.ts';
import { secondsInWordsOf } from '../../session_in_database.ts';

/** `milliseconds` as it is printed, to a tenth. */
const inMilliseconds = (milliseconds: number): string => `${milliseconds.toFixed(1)} ms`;

/** The middle one of `numbers`, or the lower of the two in the middle; 0 for none. */
const medianOf = (numbers: ReadonlyArray<number>): number => [...numbers].sort((left, right) => left - right)[Math.floor((numbers.length - 1) / 2)] ?? 0;

export class TickLog {
	readonly #roomId: string;
	/** How long an agent may take for one answer, as a line says it. */
	readonly #millisecondsForAgentQuestion: number;
	/** How long each tick took, in order. */
	readonly #ticks: Array<number> = [];
	/** The longest answer of each agent that was asked, by actor index. */
	readonly #longestAnswers = new Map<number, number>();
	/** Whether it was said that a tick took longer than the time between two. */
	#isSlowTickSaid = false;
	/** The actors whose agent it was said of that it passed its time. */
	readonly #lateAgentsSaid = new Set<number>();

	constructor({ roomId, millisecondsForAgentQuestion }: { readonly roomId: string; readonly millisecondsForAgentQuestion: number }) {
		this.#roomId = roomId;
		this.#millisecondsForAgentQuestion = millisecondsForAgentQuestion;
	}

	/** Keeps the times of `tickWithAgents`, and gives the lines to print after it: an agent that was frozen, and the first time an agent passed its time and a tick took longer than the time between two. */
	linesAfter({ agentAnswers, tickMilliseconds }: Pick<TickWithAgents, 'agentAnswers' | 'tickMilliseconds'>): ReadonlyArray<string> {
		this.#ticks.push(tickMilliseconds);
		return [...agentAnswers.flatMap((agentAnswer) => this.#linesOfAnswer(agentAnswer)), ...this.#linesOfTick(tickMilliseconds)].map((line) => this.#lineOf(line));
	}

	/** The line to print once the session is over: how it ended (`ending`), how many ticks it took since the room was opened here, the median and the longest, and each agent's longest answer. */
	lastLine(ending: string): string {
		const ticks = `${this.#ticks.length} ticks, the median ${inMilliseconds(medianOf(this.#ticks))} and the longest ${inMilliseconds(Math.max(0, ...this.#ticks))}`;
		const answers = [...this.#longestAnswers].sort(([left], [right]) => left - right).map(([actorIndex, milliseconds]) => `, the longest answer of the agent of actor ${actorIndex} ${inMilliseconds(milliseconds)}`);
		return this.#lineOf(`${ending}: ${ticks}${answers.join('')}`);
	}

	#linesOfAnswer({ actorIndex, milliseconds, isLate, failure }: AgentAnswer): ReadonlyArray<string> {
		this.#longestAnswers.set(actorIndex, Math.max(milliseconds, this.#longestAnswers.get(actorIndex) ?? 0));
		if (failure !== undefined) {
			return [`${messageOfSessionFailure(failure)}: it is frozen, and its actor stands still from now on`];
		}
		if (!isLate || this.#lateAgentsSaid.has(actorIndex)) {
			return [];
		}
		this.#lateAgentsSaid.add(actorIndex);
		return [`the agent of actor ${actorIndex} took more than ${secondsInWordsOf(this.#millisecondsForAgentQuestion)} for an action: it chose nothing, and is asked again`];
	}

	#linesOfTick(tickMilliseconds: number): ReadonlyArray<string> {
		if (this.#isSlowTickSaid || tickMilliseconds <= TICK_MILLISECONDS) {
			return [];
		}
		this.#isSlowTickSaid = true;
		return [`a tick took ${inMilliseconds(tickMilliseconds)}, longer than the ${TICK_MILLISECONDS} ms between two ticks, so the session runs slower than the clock`];
	}

	#lineOf(line: string): string {
		return `room ${this.#roomId}: ${line}`;
	}
}
