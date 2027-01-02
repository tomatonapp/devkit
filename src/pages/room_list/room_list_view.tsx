/**
 * The room list, as React: the devkit's page at `/`, which lists the app's
 * rooms, each a link to its room, and has a form that opens a room and goes
 * to it.
 *
 * It is the devkit's own, not the site's: the site's list of rooms has users
 * and signing in.
 */
import './room_list.css';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { List, ListItem } from '@astryxdesign/core/List';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { useNavigate } from '@tanstack/react-router';
import { Effect, type Layer } from 'effect';
import type { HttpClient } from 'effect/http';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import type { NewActor } from '../../shared/api_shapes.ts';
import type { ConfigNames } from '../../shared/config.ts';
import type { ListedAgent, ListedRoom, ReadableApp, RoomListData } from '../../shared/room_list_data.ts';
import { useRoomPageLocale, wordsShownOf } from '../room_page/room_locale.ts';
import { ClockFields, clockSentOf, firstClockOf } from './clock_fields.tsx';
import { ConfigFields, type ConfigTyped, configSentOf, firstConfigTypedOf } from './config_fields.tsx';
import { rootSeedsTypedOf, sendNewRoomRequest } from './new_room_request.ts';

/** One place of the form: who takes it, as it is chosen, `person`, or `agent:` and the agent's id, and the config of an agent's. */
type Place = { readonly choice: string; readonly configTyped: ConfigTyped };

/** The value the choice of who takes a place has for a person. */
const PERSON_CHOICE = 'person';
/** The value the choice of who takes a place has for an agent: `agent:` and its id. */
const AGENT_CHOICE_PREFIX = 'agent:';

/** The one of `agents` that `choice` names; undefined for a person. */
const agentOfChoice = ({ agents, choice }: { readonly agents: ReadonlyArray<ListedAgent>; readonly choice: string }): ListedAgent | undefined => agents.find(({ id }) => choice === `${AGENT_CHOICE_PREFIX}${id}`);

/** A place once `choice` is chosen for it: an agent's config begins at the agent's defaults. */
const placeOfChoice = ({ agents, choice }: { readonly agents: ReadonlyArray<ListedAgent>; readonly choice: string }): Place => ({
	choice,
	configTyped: firstConfigTypedOf(agentOfChoice({ agents, choice })?.config.defaultConfig ?? {}),
});

/** The places of the form as it opens: the first a person's, and the others the first agent's (or people's, for an app with none). */
const firstPlacesOf = ({ agents, maxActors }: ReadableApp): ReadonlyArray<Place> =>
	Array.from({ length: maxActors }, (_, place) => placeOfChoice({ agents, choice: place === 0 || agents[0] === undefined ? PERSON_CHOICE : `${AGENT_CHOICE_PREFIX}${agents[0].id}` }));

/** The actor one place of the form is: a person, or the agent chosen, with its config. */
const actorOfPlace = ({ agents, place: { choice, configTyped } }: { readonly agents: ReadonlyArray<ListedAgent>; readonly place: Place }): NewActor => {
	const agent = agentOfChoice({ agents, choice });
	return agent === undefined ? { type: 'person' } : { type: 'agent', id: agent.id, config: configSentOf({ fields: agent.config.fields, typed: configTyped }) };
};

/** Who takes part in a room, each by name, marked as a person or an agent. */
const ActorsOfRoom = ({ actors }: { readonly actors: Extract<ListedRoom, { readonly actors: unknown }>['actors'] }): ReactNode => (
	<span className="actors">
		{actors.map(({ name, isPerson }, actorIndex) => (
			<span key={actorIndex} className="actor">
				{name}
				<Badge className="kind" variant={isPerson ? 'info' : 'neutral'} label={isPerson ? 'person' : 'agent'} />
			</span>
		))}
	</span>
);

/** One row of the list: the room's link, and who takes part (and who of them are people); or why it cannot be read. */
const ListedRoomView = ({ room, appId }: { readonly room: ListedRoom; readonly appId: string }): ReactNode =>
	'message' in room ? (
		<ListItem label={`Room ${room.roomId}`} href={`/${appId}/room/${room.roomId}`} description={<Text color="secondary">{`cannot be read: ${room.message}`}</Text>} />
	) : (
		<ListItem label={`Room ${room.roomId}`} href={`/${appId}/room/${room.roomId}`} description={<ActorsOfRoom actors={room.actors} />} />
	);

/** The list of the rooms of the app `appId`, or a line that says there is none. */
const Rooms = ({ rooms, appId }: { readonly rooms: ReadonlyArray<ListedRoom>; readonly appId: string }): ReactNode =>
	rooms.length === 0 ? (
		<Text as="p" id="rooms">
			No room yet.
		</Text>
	) : (
		<List id="rooms" hasDividers>
			{rooms.map((room) => (
				<ListedRoomView key={room.roomId} room={room} appId={appId} />
			))}
		</List>
	);

/** How many actors a new room has: a choice when the app takes several numbers, and the number otherwise. */
const ActorCountChoice = ({ app, count, onChange }: { readonly app: ReadableApp; readonly count: number; readonly onChange: (count: number) => void }): ReactNode => {
	const counts = Array.from({ length: app.maxActors - app.minActors + 1 }, (_, offset) => app.minActors + offset);
	return counts.length > 1 ? (
		<Selector id="actor-count" label="Actors" options={counts.map(String)} value={String(count)} onChange={(chosen) => onChange(Number(chosen))} width={120} />
	) : (
		<Text as="p">{`${app.minActors} ${app.minActors === 1 ? 'actor' : 'actors'}`}</Text>
	);
};

/** One place of the form, actor `placeIndex`: who takes it, a person or one of `agents`, and the form of an agent's config, named by `agentConfigNames`, each agent's in the order of their numbers. */
const PlaceChoice = ({
	agents,
	agentConfigNames,
	placeIndex,
	place,
	onChange,
}: {
	readonly agents: ReadonlyArray<ListedAgent>;
	readonly agentConfigNames: ReadonlyArray<ConfigNames>;
	readonly placeIndex: number;
	readonly place: Place;
	readonly onChange: (place: Place) => void;
}): ReactNode => {
	const agent = agentOfChoice({ agents, choice: place.choice });
	return (
		<div className="place">
			<Text className="place-name" color="secondary">{`Actor ${placeIndex + 1}`}</Text>
			<Selector
				label={`Who is actor ${placeIndex + 1}`}
				isLabelHidden
				options={[{ value: PERSON_CHOICE, label: 'A person' }, ...agents.map(({ id, name }) => ({ value: `${AGENT_CHOICE_PREFIX}${id}`, label: `Agent: ${name}` }))]}
				value={place.choice}
				onChange={(choice) => onChange(placeOfChoice({ agents, choice }))}
				width={240}
			/>
			{agent === undefined ? null : (
				<ConfigFields
					id={`actor-${placeIndex}-config`}
					label={`Config of actor ${placeIndex + 1}`}
					fields={agent.config.fields}
					names={agentConfigNames[agents.indexOf(agent)] ?? {}}
					typed={place.configTyped}
					onChange={(configTyped) => onChange({ ...place, configTyped })}
				/>
			)}
		</div>
	);
};

/** The form that opens a room of `app`, whose app id is `appId`, through the proxy on the host of `pageOrigin`, and goes to it; says why when none was opened. */
const NewRoomForm = ({
	app,
	appId,
	maxRootSeed,
	pageOrigin,
	httpClientLayer,
}: {
	readonly app: ReadableApp;
	readonly appId: string;
	readonly maxRootSeed: number;
	readonly pageOrigin: string;
	readonly httpClientLayer: Layer.Layer<HttpClient.HttpClient>;
}): ReactNode => {
	const navigate = useNavigate();
	const [count, setCount] = useState(app.minActors);
	const [places, setPlaces] = useState(() => firstPlacesOf(app));
	const [configTyped, setConfigTyped] = useState(() => firstConfigTypedOf(app.config.defaultConfig));
	const [locale] = useRoomPageLocale();
	const configNames = wordsShownOf({ app: app.configNames, locale });
	const [clock, setClock] = useState(() => firstClockOf(app));
	const [rootSeeds, setRootSeeds] = useState('');
	const [refusal, setRefusal] = useState('');
	const [isOpening, setOpening] = useState(false);
	const changePlace = ({ placeIndex, place }: { readonly placeIndex: number; readonly place: Place }): void =>
		setPlaces((before) => before.map((kept, index) => (index === placeIndex ? place : kept)));
	const openRoom = (submitted: FormEvent): void => {
		submitted.preventDefault();
		setRefusal('');
		setOpening(true);
		const asked = {
			actors: places.slice(0, count).map((place) => actorOfPlace({ agents: app.agents, place })),
			config: configSentOf({ fields: app.config.fields, typed: configTyped }),
			rootSeeds: rootSeedsTypedOf(rootSeeds),
			clock: clock === undefined ? undefined : clockSentOf(clock),
		};
		void Effect.runPromise(sendNewRoomRequest({ pageOrigin, ...asked }).pipe(Effect.provide(httpClientLayer))).then((outcome) => {
			setOpening(false);
			if ('roomId' in outcome) {
				void navigate({ to: '/$appId/room/$roomId', params: { appId, roomId: outcome.roomId } });
				return;
			}
			setRefusal(outcome.message);
		});
	};
	return (
		<Card>
			<form id="new-room" onSubmit={openRoom}>
				<VStack gap={4}>
					<Heading level={2}>Open a room</Heading>
					<ActorCountChoice app={app} count={count} onChange={setCount} />
					<div className="places">
						{places.slice(0, count).map((place, placeIndex) => (
							<PlaceChoice
								key={placeIndex}
								agents={app.agents}
								agentConfigNames={configNames?.agentConfigs ?? []}
								placeIndex={placeIndex}
								place={place}
								onChange={(changed) => changePlace({ placeIndex, place: changed })}
							/>
						))}
					</div>
					<ConfigFields id="app-config" label="Config of the app" fields={app.config.fields} names={configNames?.config ?? {}} typed={configTyped} onChange={setConfigTyped} />
					{app.type === 'async' && clock !== undefined ? <ClockFields sessionSeconds={app.sessionSeconds} clock={clock} onChange={setClock} /> : null}
					<TextInput
						id="root-seeds"
						label="Root seeds"
						description={`To start the same session again, type its root seeds, separated by commas: four for each seed, the session's, the order's, then each actor's, each a whole number from 0 to ${maxRootSeed}.`}
						placeholder="drawn at random"
						hasSpellCheck={false}
						value={rootSeeds}
						onChange={setRootSeeds}
					/>
					<div>
						<Button type="submit" variant="primary" label="Open the room" isLoading={isOpening} />
					</div>
					<div id="refusal" role="alert">
						{refusal === '' ? null : <Banner status="error" title={refusal} />}
					</div>
				</VStack>
			</form>
		</Card>
	);
};

/** The room list of `data`, whose rooms are opened through the proxy on the host of `pageOrigin`, by the HTTP client of `httpClientLayer`. An app that cannot be read is said, and no room can be opened then. */
export const RoomList = ({
	data,
	pageOrigin,
	httpClientLayer,
}: {
	readonly data: RoomListData;
	readonly pageOrigin: string;
	readonly httpClientLayer: Layer.Layer<HttpClient.HttpClient>;
}): ReactNode => {
	const { app, appId } = data;
	const title = 'title' in app ? app.title : 'The devkit';
	useEffect(() => {
		document.title = `${title}: rooms`;
	}, [title]);
	return (
		<main className="room-list">
			<VStack gap={4}>
				<Heading level={1}>{title}</Heading>
				<Text as="p" type="supporting" color="secondary">{`For development, on this computer: each room is an artifact in ${data.roomsFolder}, kept by the devkit.`}</Text>
				{'title' in app ? null : <Banner status="error" title={`The app cannot be read: ${app.message}`} />}
				<Heading level={2}>Rooms</Heading>
				<Rooms rooms={data.rooms} appId={appId} />
				{'title' in app ? <NewRoomForm app={app} appId={appId} maxRootSeed={data.maxRootSeed} pageOrigin={pageOrigin} httpClientLayer={httpClientLayer} /> : null}
			</VStack>
		</main>
	);
};
