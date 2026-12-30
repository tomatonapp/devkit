/** What the devkit prints of an async room's session, and that each thing is said once. */
import { describe, expect, it } from 'vitest';
import type { AgentAnswer } from '../../../async_session_in_database.ts';
import { TickLog } from '../tick_log.ts';

const logOf = (): TickLog => new TickLog({ roomId: 'r1', millisecondsForAgentQuestion: 1_000 });

const answerOf = (answer: Partial<AgentAnswer> = {}): AgentAnswer => ({ actorIndex: 1, milliseconds: 2, isLate: false, ...answer });

/** The lines after a tick of `tickMilliseconds` with `agentAnswers`. */
const linesAfter = ({ log, tickMilliseconds = 1, agentAnswers = [] }: { readonly log: TickLog; readonly tickMilliseconds?: number; readonly agentAnswers?: ReadonlyArray<AgentAnswer> }) =>
	log.linesAfter({ tickMilliseconds, agentAnswers });

describe('linesAfter', () => {
	it('says nothing of a tick and an answer that are in time', () => {
		expect(linesAfter({ log: logOf(), tickMilliseconds: 30, agentAnswers: [answerOf()] })).toEqual([]);
	});

	it('says how long the first tick over 30 ms took, and nothing of those after it', () => {
		const log = logOf();
		expect([linesAfter({ log, tickMilliseconds: 43.21 }), linesAfter({ log, tickMilliseconds: 99 })]).toEqual([
			['room r1: a tick took 43.2 ms, longer than the 30 ms between two ticks, so the session runs slower than the clock'],
			[],
		]);
	});

	it('says which agent was frozen, and why, with the path', () => {
		const failure = { type: 'actor', actorIndex: 1, path: 'states.start', message: 'division by zero' } as const;
		expect(linesAfter({ log: logOf(), agentAnswers: [answerOf({ failure })] })).toEqual(['room r1: the agent of actor 1 failed at states.start: division by zero: it is frozen, and its actor stands still from now on']);
	});

	it('says that an agent passed its time, once for each agent', () => {
		const log = logOf();
		const late = answerOf({ isLate: true, milliseconds: 1_001 });
		const lines = [linesAfter({ log, agentAnswers: [late] }), linesAfter({ log, agentAnswers: [late, { ...late, actorIndex: 2 }] })];
		expect(lines).toEqual([1, 2].map((actorIndex) => [`room r1: the agent of actor ${actorIndex} took more than 1 second for an action: it chose nothing, and is asked again`]));
	});
});

describe('lastLine', () => {
	it("says how many ticks there were, the median and the longest, and each agent's longest answer, in actor order", () => {
		const log = logOf();
		linesAfter({ log, tickMilliseconds: 3, agentAnswers: [answerOf({ actorIndex: 2, milliseconds: 7 }), answerOf({ milliseconds: 5 })] });
		linesAfter({ log, tickMilliseconds: 1, agentAnswers: [answerOf({ milliseconds: 4 })] });
		linesAfter({ log, tickMilliseconds: 12 });
		expect(log.lastLine('over')).toBe('room r1: over: 3 ticks, the median 3.0 ms and the longest 12.0 ms, the longest answer of the agent of actor 1 5.0 ms, the longest answer of the agent of actor 2 7.0 ms');
	});
});
