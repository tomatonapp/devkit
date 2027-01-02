/**
 * A session proceeded straight through by the session service alone, on a
 * database in memory: no transaction, no time limit, nothing resumed and
 * nothing of the devkit's. It is what the tests compare the sessions the devkit
 * keeps with.
 */
import { AgentActorService, type Config, seedsOf, SyncSessionService, toJsonLines, type TomatonAction } from '@tomatonapp/session-service';
import { IN_MEMORY, openSessionDatabase } from '@tomatonapp/session-service/node';
import type { TestAgent, TestApp } from '@tomatonapp/tomaton-app/test';
import { Effect } from 'effect';
import type { AgentOfActor } from '../session_in_database.ts';

/** A session of `app`, from the seeds `seedsOf` makes from `seed`. */
export interface StraightThrough {
	readonly app: TestApp;
	/** The number of each actor's agent, in actor order, `undefined` for a person. */
	readonly agentNumbers: ReadonlyArray<number | undefined>;
	readonly seed: number;
	/** What the persons send, one after another, each by whichever of them the scene waits for first. */
	readonly actions?: ReadonlyArray<TomatonAction>;
}

/** What an actor of `testAgent` is opened with, at its agent's defaults unless given a `config`. */
export const agentOfActorOf = ({ testAgent: { agent, init, initialContext, defaultConfig }, config = defaultConfig }: { readonly testAgent: TestAgent; readonly config?: Config }): AgentOfActor => ({ agent, init, initialContext, config });

/** The record of the session, as JSON Lines, once it is over or waits for a person with no action left to send. */
export const recordStraightThrough = ({ app, agentNumbers, seed, actions = [] }: StraightThrough): Promise<string> =>
	Effect.runPromise(
		Effect.gen(function* () {
			const database = yield* openSessionDatabase(IN_MEMORY);
			const seeds = seedsOf({ seed, actorCount: agentNumbers.length });
			const { service } = yield* SyncSessionService.open({ database, app, config: app.defaultConfig, actorCount: agentNumbers.length, seeds, listeners: [] });
			const agents = new Map<number, AgentActorService>();
			for (const [actorIndex, agentNumber] of agentNumbers.entries()) {
				const testAgent = agentNumber === undefined ? undefined : app.agents[agentNumber];
				if (testAgent !== undefined) {
					agents.set(actorIndex, yield* AgentActorService.open({ database, actorIndex, actorCount: agentNumbers.length, ...agentOfActorOf({ testAgent }), seed: seeds.actorSeeds[actorIndex] ?? [] }));
				}
			}
			const left = [...actions];
			for (;;) {
				const { scene, isSceneReady, isOver } = yield* service.readSceneStanding();
				if (isSceneReady) {
					yield* service.performScene({ listeners: [] });
					continue;
				}
				const [state] = isOver ? [] : yield* service.readActorStatesYetToSubmit();
				const agent = state === undefined ? undefined : agents.get(state.actorIndex);
				const action = agent === undefined && state !== undefined ? left.shift() : undefined;
				if (state !== undefined && agent !== undefined) {
					yield* service.submitAgentAction({ ...(yield* agent.chooseAction({ scene, state })), scene });
				} else if (state !== undefined && action !== undefined) {
					yield* service.submit({ actorIndex: state.actorIndex, scene, action });
				} else {
					return toJsonLines(yield* service.readRecord());
				}
			}
		}),
	);
