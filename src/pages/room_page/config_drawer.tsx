/** What was chosen for the session, on the room page: a button, and the drawer it opens with the config of the app and of each agent actor, in the words of the locale shown. */
import { Button } from '@astryxdesign/core/Button';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { VStack } from '@astryxdesign/core/VStack';
import { type ReactNode, useState } from 'react';
import type { Config, ConfigNames } from '../../shared/config.ts';
import type { RoomPageData } from '../../shared/room_page_data.ts';
import { fieldInWords, valueInWords } from '../config_words.ts';
import { actorInWords } from './room_bar.tsx';
import { directoryWordsOf } from './room_locale.ts';

/** One config of the room: whose it is, in words, what was chosen, and the names of its fields. */
type RoomConfig = { readonly ofWhom: string; readonly config: Config; readonly names: ConfigNames };

/** Each config of the room that has a field, the app's first and then each agent actor's, in the words a person of `locale` is shown. */
export const roomConfigsOf = ({ data, locale }: { readonly data: RoomPageData; readonly locale: string }): ReadonlyArray<RoomConfig> => {
	const { displayStrings } = directoryWordsOf({ app: data.app, locale });
	return [
		{ ofWhom: 'The app', config: data.config, names: displayStrings.config },
		...data.agentActorConfigs.map(({ actorIndex, agentNumber, config }) => ({ ofWhom: actorInWords({ data, actorIndex }), config, names: displayStrings.agentConfigs[agentNumber] ?? {} })),
	].filter(({ config }) => Object.keys(config).length > 0);
};

/** One config: whose it is, and each field with what was chosen. */
const RoomConfigView = ({ ofWhom, config, names }: RoomConfig): ReactNode => (
	<section aria-label={ofWhom}>
		<MetadataList title={ofWhom}>
			{Object.entries(config).map(([name, value]) => (
				<MetadataListItem key={name} label={fieldInWords({ names, name })}>
					{valueInWords({ names, name, value })}
				</MetadataListItem>
			))}
		</MetadataList>
	</section>
);

/** The button that opens and closes the configs of the room, and their drawer; nothing for a room nothing was to be chosen for. */
export const ConfigButton = ({ data, locale }: { readonly data: RoomPageData; readonly locale: string }): ReactNode => {
	const [isOpen, setOpen] = useState(false);
	const roomConfigs = roomConfigsOf({ data, locale });
	return roomConfigs.length === 0 ? null : (
		<>
			<Button className="config-button" label="Config" variant="secondary" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)} />
			<Drawer className="config" label="Config" side="start" width={360} hasScrim={false} isOpen={isOpen} onOpenChange={setOpen}>
				<DrawerHeader title="Config" onOpenChange={setOpen} />
				<VStack gap={4}>
					{roomConfigs.map((roomConfig, index) => (
						<RoomConfigView key={index} {...roomConfig} />
					))}
				</VStack>
			</Drawer>
		</>
	);
};
