/**
 * What the devkit's pages show of a room, worked out from who takes part in it
 * (`StartedActor`: each actor a person, or an agent by its id, which in an
 * app is its number) and from the app.
 */
import type { AppFiles } from '@tomatonapp/tomaton-app';
import type { RoomActor } from '@tomatonapp/session-controller';
import type { SceneStanding } from '@tomatonapp/session-service';
import { type ListedArtifact, personNameOf, type StartedActor } from '../artifacts/artifacts.ts';
import { isAgentNumberWritten } from '../artifacts/session_files.ts';
import type { ListedRoom } from '../shared/room_list_data.ts';
import { type AgentActorConfig, AUDIENCE } from '../shared/room_page_data.ts';
import { PERSON_ICON } from './person_icon.ts';
import { agentIconOf } from './served_app.ts';

/** The agents of the app as the pages name them: each one's id and name. */
export type NamedAgents = ReadonlyArray<{ readonly id: string; readonly name: string }>;

/** The number of the agent of `id`, which in an app is its number; -1 for an id that is not one. */
const agentNumberOf = (id: string): number => (isAgentNumberWritten(id) ? Number(id) : -1);

/** The name each actor of a room goes by, in actor order: a person's, `Actor <their actor number>`, an agent's in the app's default locale directory, or the agent's id when the app does not name it. */
export const namesOfActors = ({ actors, agents }: { readonly actors: ReadonlyArray<StartedActor>; readonly agents: NamedAgents }): ReadonlyArray<string> =>
	actors.map((actor, actorIndex) => (actor.type === 'person' ? personNameOf(actorIndex) : (agents.find(({ id }) => id === actor.id)?.name ?? actor.id)));

/** The index of each actor of a room who is a person. */
export const personIndicesOf = (actors: ReadonlyArray<StartedActor>): ReadonlyArray<number> => actors.flatMap((actor, actorIndex) => (actor.type === 'person' ? [actorIndex] : []));

/** The actors of a room as the session controller is handed them: a person by their name with the devkit's icon, an agent by its number with the app's. */
export const roomActorsOf = ({ actors, files }: { readonly actors: ReadonlyArray<StartedActor>; readonly files: AppFiles }): ReadonlyArray<RoomActor> =>
	actors.map((actor, actorIndex): RoomActor => {
		if (actor.type === 'person') {
			return { type: 'person', name: personNameOf(actorIndex), icon: PERSON_ICON };
		}
		const agentNumber = agentNumberOf(actor.id);
		return { type: 'agent', agentNumber, icon: agentIconOf({ files, agentNumber }) ?? PERSON_ICON };
	});

/** The config of each agent actor of a room, in actor order, with the number of its agent, which names its fields. */
export const agentActorConfigsOf = (actors: ReadonlyArray<StartedActor>): ReadonlyArray<AgentActorConfig> =>
	actors.flatMap((actor, actorIndex) => (actor.type === 'agent' ? [{ actorIndex, agentNumber: agentNumberOf(actor.id), config: actor.config }] : []));

/** Whose views a room shows first: the first person the scene waits for, where there are scenes (`standing`), or the first person, or the audience. */
export const firstShownOf = ({ standing, actors }: { readonly standing?: SceneStanding; readonly actors: ReadonlyArray<StartedActor> }): number =>
	standing?.actorsYetToSubmit.find((actorIndex) => actors[actorIndex]?.type === 'person') ?? personIndicesOf(actors)[0] ?? AUDIENCE;

/** One room of the room list: who takes part; or why it cannot be read. */
export const listedRoomOf = ({ listed, agents }: { readonly listed: ListedArtifact; readonly agents: NamedAgents }): ListedRoom => {
	const { artifact, start } = listed;
	if (start === undefined) {
		return { roomId: artifact.roomId, message: 'it says nothing of who takes part' };
	}
	const names = namesOfActors({ actors: start.actors, agents });
	return { roomId: artifact.roomId, actors: start.actors.map((actor, actorIndex) => ({ name: names[actorIndex] ?? '', isPerson: actor.type === 'person' })) };
};
