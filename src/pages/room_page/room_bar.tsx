/**
 * The devkit's bar over a room: the way back to the room list, the app and
 * the room, whose views are shown with a menu of the others', where the
 * session stands, and whether the room's socket is open; under it, a line
 * that says the page is for development, and what the proxy responded to
 * an action with when it was not taken.
 */
import { Banner } from '@astryxdesign/core/Banner';
import { DropdownMenu, type DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { Icon } from '@astryxdesign/core/Icon';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { TopNav, TopNavHeading } from '@astryxdesign/core/TopNav';
import type { ReactNode } from 'react';
import { type RoomPageData, AUDIENCE } from '../../shared/room_page_data.ts';
import { roomPagePathOf } from './shown_actor.ts';

/** The name of whose views are shown, as the bar says it. */
const shownNameOf = ({ data, shown }: { readonly data: RoomPageData; readonly shown: number }): string =>
	shown === AUDIENCE ? 'The audience' : `Actor ${shown}: ${data.names[shown] ?? ''}`;

/** Whose views a page may show: each person, by index, and the audience. An agent's views are not shown. */
const shownActorsOf = (data: RoomPageData): ReadonlyArray<number> => [...data.personIndices, AUDIENCE];

/** The rows of the menu of whose views are shown: a link to the page of each person and of the audience, the one shown marked. */
export const shownActorItemsOf = ({ data, shown }: { readonly data: RoomPageData; readonly shown: number }): Array<DropdownMenuOption> =>
	shownActorsOf(data).map((actorIndex) => ({
		label: shownNameOf({ data, shown: actorIndex }),
		href: roomPagePathOf({ appId: data.appId, roomId: data.roomId, actorIndex }),
		...(actorIndex === shown ? { icon: <Icon icon="check" /> } : {}),
	}));

/** Whose views are shown, and the menu that goes to another's; `data-actor` says whose, for the tools that drive the page. */
const ShownActorMenu = ({ data, shown }: { readonly data: RoomPageData; readonly shown: number }): ReactNode => (
	<div id="shown-actor" data-actor={shown}>
		<DropdownMenu button={{ label: `Shown as ${shownNameOf({ data, shown })}`, variant: 'ghost' }} items={shownActorItemsOf({ data, shown })} />
	</div>
);

/** Where the session stands, and whether the room's socket is open. */
const RoomStatus = ({ standing, isSocketOpen }: { readonly standing: string; readonly isSocketOpen: boolean }): ReactNode => (
	<div className="room-status">
		<Text id="standing" weight="semibold">
			{standing}
		</Text>
		<StatusDot variant={isSocketOpen ? 'success' : 'neutral'} label={isSocketOpen ? 'The socket is open' : 'The socket is closed'} />
		<Text id="socket" color="secondary">
			{isSocketOpen ? 'Connected' : 'Not connected'}
		</Text>
	</div>
);

/** The bar of the room of `data`, showing the views of `shown`, with where the session stands (`standing`), whether its socket is open, and `notice`, why the proxy did not take an action, when it did not. */
export const RoomBar = ({
	data,
	shown,
	standing,
	isSocketOpen,
	notice,
}: {
	readonly data: RoomPageData;
	readonly shown: number;
	readonly standing: string;
	readonly isSocketOpen: boolean;
	readonly notice: string;
}): ReactNode => (
	<header className="bar">
		<TopNav
			label="Room"
			heading={<TopNavHeading superheading="All rooms" superheadingHref="/" heading={data.title} subheading={`Room ${data.roomId}`} />}
			endContent={<RoomStatus standing={standing} isSocketOpen={isSocketOpen} />}
		>
			<ShownActorMenu data={data} shown={shown} />
		</TopNav>
		<Text as="p" className="development" type="supporting" color="secondary">
			For development: this page shows any person's own view, which a real room never would.
		</Text>
		<div id="notice" role="alert">
			{notice === '' ? null : <Banner status="error" title={notice} />}
		</div>
	</header>
);
