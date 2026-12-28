/**
 * Pick Up and its agent (`@tomatonapp/tomaton-v1/test`), each changed so that one
 * call goes round without end: the start, the scene of a take, or the agent's
 * question of a take. Each state it goes round computes a thousand products,
 * so that it goes round slowly enough for a time limit to stop it long before
 * `MAX_TRANSITIONS_TAKEN` ends it: about a second to its 10,000 transitions.
 */
import { pickUp, taker } from '@tomatonapp/tomaton-v1/test';

/** The numbers from 1 to 10. */
const TEN = '[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]';

/** A number computed from a thousand products: the slow part of each state that goes round. */
const SLOW_COUNT = `size(${TEN}.map(a, ${TEN}.map(b, ${TEN}.map(c, a * b * c))))`;

/** Pick Up whose init function goes round without end: its session never starts. */
export const startGoingRound = (): unknown => {
	const tomaton = pickUp();
	tomaton.initFunction.states.start.assigns.push({ path: 'context.toTake', value: `${SLOW_COUNT} > 0 ? 0 : 1` });
	tomaton.initFunction.states.start.next = [{ target: 'start' }];
	return tomaton;
};

/** Pick Up whose take of a card leads to a transient state that leads back to itself, showing no view: the scene of the first take never ends. */
export const takeGoingRound = (): unknown => {
	const tomaton = pickUp();
	tomaton.mainFunction.states.start.next[0].target = 'ponder';
	tomaton.mainFunction.states.ponder = { type: 'transient', assigns: [{ path: 'context.toTake', value: `${SLOW_COUNT} > 0 ? 1 : 0` }], next: [{ target: 'ponder' }] };
	return tomaton;
};

/** Pick Up's agent whose choosing of a take leads back to itself: its question of a take never ends. */
export const agentGoingRound = (): unknown => {
	const agent = taker();
	agent.mainFunction.states.take.assigns.push({ path: 'context.action.count', value: `${SLOW_COUNT} > 0 ? 1 : 0` });
	agent.mainFunction.states.take.next = [{ target: 'take' }];
	return agent;
};
