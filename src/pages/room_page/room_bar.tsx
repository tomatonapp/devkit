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
import { type RoomPageData, AUDIENCE, REVEALED } from '../../shared/room_page_data.ts';
import { roomPagePathOf, shownActorsOf } from './shown_actor.ts';

/** The name of the actor `actorIndex`, as the bar says it, with their number counted from 1: a person's name, which has the number already (`Actor 1`), or an agent's after it (`Actor 2: Scamp`). */
export const actorInWords = ({ data, actorIndex }: { readonly data: RoomPageData; readonly actorIndex: number }): string => {
	const name = data.names[actorIndex] ?? '';
	return data.personIndices.includes(actorIndex) ? name : `Actor ${actorIndex + 1}: ${name}`;
};

/** The name of whose views are shown, as the bar says it. */
const shownNameOf = ({ data, shown }: { readonly data: RoomPageData; readonly shown: number }): string => {
	switch (shown) {
		case AUDIENCE:
			return 'The audience';
		case REVEALED:
			return 'Everything revealed';
		default:
			return actorInWords({ data, actorIndex: shown });
	}
};

/** What the menu of whose views are shown is drawn from: the room, whose views are shown, and whether its session is over. */
type ShownActorMenuDrawn = { readonly data: RoomPageData; readonly shown: number; readonly isSessionOver: boolean };

/** The rows of the menu of whose views are shown: a link to the page of each actor the page may show, of the audience, and of the revealed views once the session is over, if it has any, the one shown marked. */
export const shownActorItemsOf = ({ data, shown, isSessionOver }: ShownActorMenuDrawn): Array<DropdownMenuOption> =>
	shownActorsOf({ data, isSessionOver }).map((actorIndex) => ({
		label: shownNameOf({ data, shown: actorIndex }),
		href: roomPagePathOf({ appId: data.appId, roomId: data.roomId, actorIndex }),
		...(actorIndex === shown ? { icon: <Icon icon="check" /> } : {}),
	}));

/** Whose views are shown, and the menu that goes to another's; `data-actor` says whose, for the tools that drive the page. */
const ShownActorMenu = ({ data, shown, isSessionOver }: ShownActorMenuDrawn): ReactNode => (
	<div id="shown-actor" data-actor={shown}>
		<DropdownMenu button={{ label: `Shown as ${shownNameOf({ data, shown })}`, variant: 'ghost' }} items={shownActorItemsOf({ data, shown, isSessionOver })} />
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

/** The bar of the room of `data`, showing the views of `shown`, with whether the session is over (`isSessionOver`) and where it stands (`standing`), whether its socket is open, and `notice`, why the proxy did not take an action, when it did not. */
export const RoomBar = ({
	data,
	shown,
	isSessionOver,
	standing,
	isSocketOpen,
	notice,
}: {
	readonly data: RoomPageData;
	readonly shown: number;
	readonly isSessionOver: boolean;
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
			<ShownActorMenu data={data} shown={shown} isSessionOver={isSessionOver} />
		</TopNav>
		<Text as="p" className="development" type="supporting" color="secondary">
			For development: this page shows any person's own view, which a real room never would.
		</Text>
		<div id="notice" role="alert">
			{notice === '' ? null : <Banner status="error" title={notice} />}
		</div>
	</header>
);
