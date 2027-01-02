/**
 * Lanes, the small async app of the devkit's tests, changed where a test needs
 * it, as the files of a whole valid app; and a whole session of it.
 *
 * Each actor walks along a lane of their own: an action of step 1 takes them
 * one place on. An actor's view has their own place, the audience's the
 * places added up, and the revealed one what was drawn at the start too. It
 * is over early once an actor is at place 100, and the places are the
 * scores. Its agents: 0 steps each time it is asked, 1 steps or stays as it
 * draws, and 2 fails at its third question.
 */
import type { SessionApp } from '@tomatonapp/session-service';
import type { Manifest } from '@tomatonapp/tomaton-app';
import { bytesOf, type Draft, jsonBytesOf, nothingToChoose, type TestApp, wholeAppOf } from '@tomatonapp/tomaton-app/test';
import { as } from './changed_apps.ts';
import { ECHOING_FRONTEND, type WrittenApp, writeWholeApp } from './test_app.ts';

const INT = { type: 'integer' };
const listOf = (items: object) => ({ type: 'array', items });
const refTo = (name: string) => ({ $ref: `#/$defs/${name}` });
const objectOf = (properties: object) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

const View = objectOf({ place: INT, drawn: INT });
const Action = objectOf({ step: { ...INT, minimum: 0, maximum: 1 } });
const CONTEXT = objectOf({ places: listOf(INT), drawn: INT });
const TO_FINAL = as('to.final', 'to');

const main = {
	$defs: { View, Action, ActorAction: objectOf({ actorIndex: INT, action: refTo('Action') }) },
	context: CONTEXT,
	input: objectOf({ actors: listOf(INT), actions: listOf(refTo('ActorAction')), elapsedMilliseconds: INT, sessionMilliseconds: INT }),
	states: {
		start: {
			assigns: [
				{
					path: as('ctx.places', 'ctx'),
					value: as('actors.map(a, ctx.places[a] + sum(actions.filter(sent, sent.actorIndex == a).map(sent, sent.action.step)))', 'actors', 'ctx', 'sum', 'actions'),
				},
			],
			next: TO_FINAL,
		},
	},
	extractors: {
		views: { ...as('actors.map(a, View(ctx.places[a], -1))', 'actors', 'ctx', 'View'), returns: listOf(refTo('View')) },
		audienceView: { ...as('View(sum(ctx.places), -1)', 'sum', 'ctx', 'View'), returns: refTo('View') },
		revealedView: { ...as('View(sum(ctx.places), ctx.drawn)', 'sum', 'ctx', 'View'), returns: refTo('View') },
		isOver: { ...as('ctx.places.exists(place, place >= 100)', 'ctx'), returns: { type: 'boolean' } },
		result: { ...as('ctx.places', 'ctx'), returns: listOf(INT) },
	},
};

const init = {
	$defs: { Config: objectOf({}) },
	context: CONTEXT,
	input: objectOf({ actors: listOf(INT), sessionMilliseconds: INT, config: refTo('Config') }),
	states: {
		start: {
			assigns: [
				{ path: as('ctx.places', 'ctx'), value: as('actors.map(a, 0)', 'actors') },
				{ path: as('ctx.drawn', 'ctx'), value: as('random(0, 1000000)', 'random') },
			],
			next: TO_FINAL,
		},
	},
};

const AGENT_CONTEXT = objectOf({ askedCount: INT, step: INT });

/** An agent whose step is `step`, an expression over `ctx.askedCount`, how many times it was asked. */
const agentStepping = (step: ReturnType<typeof as>) => ({
	agent: {
		$defs: { View, Action },
		context: AGENT_CONTEXT,
		input: objectOf({ actors: listOf(INT), actorIndex: INT, view: refTo('View') }),
		states: {
			start: {
				assigns: [
					{ path: as('ctx.askedCount', 'ctx'), value: as('ctx.askedCount + 1', 'ctx') },
					{ path: as('ctx.step', 'ctx'), value: step },
				],
				next: TO_FINAL,
			},
		},
		extractors: { action: { ...as('Action(ctx.step)', 'Action', 'ctx'), returns: refTo('Action') } },
	},
	initialContext: { askedCount: 0, step: 0 },
	...nothingToChoose(AGENT_CONTEXT),
});

/** The agents of Lanes, by what each does. */
export const STEPS = 0;
export const DRAWS = 1;
export const FAILS = 2;

/** `app` with nothing in it one object with anything else in it, as its types are, so that a change is of what it names alone. */
const copyOf = (app: TestApp): TestApp => JSON.parse(JSON.stringify(app));

/** Lanes, made anew each time, after `change`. */
export const lanes = (change: (app: Draft) => void = () => undefined): TestApp => {
	const app = copyOf({
		title: 'Lanes',
		main,
		init,
		initialContext: { places: [], drawn: 0 },
		defaultConfig: {},
		configNames: {},
		agents: [
			{ name: 'Steps', ...agentStepping(as('1')) },
			{ name: 'Draws', ...agentStepping(as('random(0, 1)', 'random')) },
			{ name: 'Fails', ...agentStepping(as('1 / (ctx.askedCount == 3 ? 0 : 1)', 'ctx')) },
		],
	});
	change(app);
	return app;
};

/** The numbers from 1 to 10. */
const TEN = '[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]';

/** A number computed from a thousand products: the slow part of each state that goes round. */
const SLOW_COUNT = `size(${TEN}.map(a, ${TEN}.map(b, ${TEN}.map(c, a * b * c))))`;

/** A state that leads back to itself for as long as `isGoing`, computing a thousand products each time, and assigns `path` what it had. */
const stateGoingRound = ({ path, isGoing }: { readonly path: string; readonly isGoing: string }) => ({
	around: { assigns: [{ path: as(path, 'ctx'), value: as(`${path} + 0 * ${SLOW_COUNT}`, 'ctx') }], next: as(`${isGoing} ? to.around : to.final`, 'ctx', 'to') },
});

/** Lanes whose `init.json` goes round without end: its session never starts. */
export const startOfLanesGoingRound = (): TestApp =>
	lanes(({ init: { states } }) => {
		states.start.next = as('to.around', 'to');
		Object.assign(states, stateGoingRound({ path: 'ctx.drawn', isGoing: 'ctx.drawn >= 0' }));
	});

/** Lanes whose tick goes round without end once an actor is at place 2. */
export const tickGoingRound = (): TestApp =>
	lanes(({ main: { states } }) => {
		states.start.next = as('to.around', 'to');
		Object.assign(states, stateGoingRound({ path: 'ctx.drawn', isGoing: 'ctx.places.exists(place, place >= 2)' }));
	});

/** Lanes whose agent 0 goes round without end at its second question, and never counts it, so that it does at each after it. */
export const agentGoingRoundLate = (): TestApp =>
	lanes(({ agents }) => {
		const { states } = agents[STEPS].agent;
		states.start.next = as('to.around', 'to');
		Object.assign(states, stateGoingRound({ path: 'ctx.step', isGoing: 'ctx.askedCount == 2' }));
	});

/** Lanes whose rules divide by zero at the tick that takes an actor to `place`. */
export const failingAtPlace = (place: number): TestApp =>
	lanes(({ main: { states } }) => states.start.assigns.push({ path: as('ctx.drawn', 'ctx'), value: as(`ctx.drawn / (ctx.places.exists(place, place >= ${place}) ? 0 : 1)`, 'ctx') }));

/** Lanes whose agent 0 gives a step of 2, past the most an `Action` may have: its rules run well, and what they give is no action of the app. */
export const agentGivingNoAction = (): TestApp =>
	lanes(({ agents }) => Object.assign(agents[STEPS].agent.states.start.assigns[1].value, as('2')));

/** Lanes that is over once an actor is at `place`, long before its time is. */
export const overAtPlace = (place: number): TestApp => lanes(({ main: { extractors } }) => Object.assign(extractors.isOver, as(`ctx.places.exists(place, place >= ${place})`, 'ctx')));

/** What a session of `app` is opened with, of its `schema/`. */
export const sessionAppOf = ({ main: rules, init: start, initialContext }: TestApp): SessionApp => ({ main: rules, init: start, initialContext });

/** The manifest of Lanes: 1 to 4 actors, and a session of 10 to 20 seconds. */
export const lanesManifest = (app: TestApp): Extract<Manifest, { readonly type: 'async' }> => ({
	schemaVersion: 3,
	type: 'async',
	actors: { min: 1, max: 4 },
	sessionSeconds: { min: 10, max: 20 },
	agentCount: app.agents.length,
	localeDirectories: { 'en-US': 'en' },
	defaultLocaleDirectory: 'en',
});

/** The files of a whole valid app of `app`, Lanes unless given a changed one. */
export const lanesFiles = (app: TestApp = lanes()): Map<string, Uint8Array> =>
	new Map([...wholeAppOf(app), ['manifest.json', jsonBytesOf(lanesManifest(app))], ['frontend/script.js', bytesOf(ECHOING_FRONTEND)]]);

/** Writes Lanes, or `app`, a changed one, for the test file `name`. */
export const writeLanes = ({ name, app }: { readonly name: string; readonly app?: TestApp }): WrittenApp => writeWholeApp({ name, files: lanesFiles(app) });
