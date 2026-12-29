/** The test apps of `@tomatonapp/tomaton-app`, changed where the devkit's tests need it. Each is still valid. */
import { type Draft, ownNumber, pickUp, type TestApp } from '@tomatonapp/tomaton-app/test';

/** An expression, with the names it uses. */
export const as = (expression: string, ...scope: ReadonlyArray<string>) => ({ expression, scope });

/** Pick Up after `change`. Nothing in it is one object with anything else in it, as types are in a test app, so a change is of what it names alone. */
export const changedPickUp = (change: (app: Draft) => void): TestApp => {
	const copy = JSON.parse(JSON.stringify(pickUp()));
	change(copy);
	return copy;
};

/** Pick Up with everyone active until it is over, so that one action makes no scene ready. */
export const everyoneActive = (): TestApp =>
	changedPickUp(({ main }) => Object.assign(main.extractors.activeActors, as('size(ctx.deck) == 0 || ctx.actionCount >= 20 ? [] : actors', 'ctx', 'actors')));

/** Pick Up whose `Action` holds its count from 0 to 3, and whose agent 1 chooses 9 once it has counted that it was asked: its rules run well, and what they give is past the limit. */
export const agentPastTheLimit = (): TestApp =>
	changedPickUp(({ main, agents }) => {
		const count = { type: 'integer', minimum: 0, maximum: 3 };
		main.$defs.Action.properties.count = count;
		for (const { agent } of agents) {
			agent.$defs.Action.properties.count = count;
		}
		agents[1].agent.states = structuredClone(agents[0].agent.states);
		agents[1].agent.extractors.action.expression = 'Action(9)';
	});

/** Own Number with everyone active at once: each sends their guess for the one scene, whose views, one for each guess, show each actor their own number alone. */
export const ownNumberAtOnce = (): TestApp => {
	const app = ownNumber();
	Object.assign(app.main.extractors.activeActors, as('ctx.guessCount >= size(actors) ? [] : actors', 'ctx', 'actors'));
	return app;
};
