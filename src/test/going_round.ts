/**
 * Pick Up (`@tomatonapp/tomaton-app/test`), changed so that one call goes round
 * without end: the start, the scene of an action, or an agent's question. Each
 * state it goes round computes a thousand products, so that it goes round
 * slowly enough for a time limit to stop it long before the session service's
 * limit of 10,000 states does.
 */
import type { TestApp } from '@tomatonapp/tomaton-app/test';
import { as, changedPickUp } from './changed_apps.ts';

/** The numbers from 1 to 10. */
const TEN = '[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]';

/** A number computed from a thousand products: the slow part of each state that goes round. */
const SLOW_COUNT = `size(${TEN}.map(a, ${TEN}.map(b, ${TEN}.map(c, a * b * c))))`;

/** Pick Up whose `init.json` goes round without end: its session never starts. */
export const startGoingRound = (): TestApp =>
	changedPickUp(({ init }) => {
		init.states.start.next = as('to.around', 'to');
		init.states.around = { assigns: [{ path: as('ctx.toTake', 'ctx'), value: as(SLOW_COUNT) }], next: as('ctx.toTake < 0 ? to.final : to.around', 'ctx', 'to') };
	});

/** Pick Up whose action leads to a state that leads back to itself: its first scene never ends. */
export const takeGoingRound = (): TestApp =>
	changedPickUp(({ main }) => {
		main.states.start.next = as('ctx.toTake < 0 ? to.deal : to.ponder', 'ctx', 'to');
		main.states.ponder = { assigns: [{ path: as('ctx.toTake', 'ctx'), value: as(SLOW_COUNT) }], next: as('ctx.toTake < 0 ? to.goOn : to.ponder', 'ctx', 'to') };
	});

/** Pick Up whose agent 0 leads to a state that leads back to itself, counting each time in its context: its question never ends. */
export const agentGoingRound = (): TestApp =>
	changedPickUp(({ agents }) => {
		const { states } = agents[0].agent;
		states.start.next = as('to.around', 'to');
		states.around = { assigns: [{ path: as('ctx.askedCount', 'ctx'), value: as(`ctx.askedCount + ${SLOW_COUNT}`, 'ctx') }], next: as('ctx.askedCount < 0 ? to.final : to.around', 'ctx', 'to') };
	});
