/**
 * The app's description on the room page: a button that opens it, and a
 * drawer beside the frame with the text of the person's locale directory.
 * It is the one thing an author wrote that the devkit's own page shows, so
 * it is drawn by `Description`, which lets nothing else of the author's in.
 * The drawer covers nothing else of the page, and the views go on beside it.
 */
import { Button } from '@astryxdesign/core/Button';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { Icon } from '@astryxdesign/core/Icon';
import type { ReactNode } from 'react';
import type { RoomPageApp } from '../../../shared/room_page_data.ts';
import { directoryWordsOf } from '../room_locale.ts';
import { Description } from './description.tsx';

/** The description a person of `locale` is shown: its locale directory's, or the default directory's; '' for an app with none. */
export const descriptionOf = ({ app, locale }: { readonly app: RoomPageApp; readonly locale: string }): string =>
	directoryWordsOf({ app, locale }).description;

/** The button that opens the description when it is closed (`isOpen`), and closes it when it is open, through `onOpenChange`. */
export const DescriptionButton = ({ isOpen, onOpenChange }: { readonly isOpen: boolean; readonly onOpenChange: (isOpen: boolean) => void }): ReactNode => (
	<Button
		className="description-button"
		label="Description"
		icon={<Icon icon="info" />}
		variant="secondary"
		aria-expanded={isOpen}
		onClick={() => onOpenChange(!isOpen)}
	/>
);

/** The drawer of `description`, the app's description in Markdown, its pictures under `picturesAddress` and its headings under the drawer's own, open or not (`isOpen`); its close button and Escape tell `onOpenChange`. */
export const DescriptionDrawer = ({
	description,
	picturesAddress,
	isOpen,
	onOpenChange,
}: {
	readonly description: string;
	readonly picturesAddress: string;
	readonly isOpen: boolean;
	readonly onOpenChange: (isOpen: boolean) => void;
}): ReactNode => (
	<Drawer
		className="description"
		label="Description"
		side="end"
		width={420}
		hasScrim={false}
		isOpen={isOpen}
		onOpenChange={onOpenChange}
	>
		<DrawerHeader title="Description" onOpenChange={onOpenChange} />
		<div className="description-text">
			<Description markdown={description} picturesAddress={picturesAddress} headingShift={2} />
		</div>
	</Drawer>
);
