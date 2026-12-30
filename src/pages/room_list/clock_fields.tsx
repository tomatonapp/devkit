/** The fields of the room list's form that only an async app has: how long the session lasts, and how long it is counted down to. */
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { ReactNode } from 'react';
import type { NewRoomRequest } from '../../shared/api_shapes.ts';
import { COUNTDOWN_SECONDS } from '../../shared/countdown.ts';
import type { ListedAppType, ReadableApp } from '../../shared/room_list_data.ts';

/** What is typed in the two fields, in seconds. */
export type ClockTyped = { readonly sessionSeconds: string; readonly countdownSeconds: string };

/** The two fields as the form of `app` opens: the longest session, and the countdown a room is given when none is asked for; undefined for a sync app, which has neither. */
export const firstClockOf = (app: ReadableApp): ClockTyped | undefined =>
	app.type === 'async' ? { sessionSeconds: String(app.sessionSeconds.max), countdownSeconds: String(COUNTDOWN_SECONDS.whenNotGiven) } : undefined;

/** A number of seconds as it was typed: a number where it is written as one, and the text typed otherwise, so that the proxy refuses it in its own words. */
const secondsOf = (written: string): number | string => (/^\s*\d+\s*$/u.test(written) ? Number(written) : written.trim());

/** What the request to open a room is sent for the two fields. */
export const clockSentOf = ({ sessionSeconds, countdownSeconds }: ClockTyped): Pick<NewRoomRequest, 'sessionSeconds' | 'countdownSeconds'> => ({
	sessionSeconds: secondsOf(sessionSeconds),
	countdownSeconds: secondsOf(countdownSeconds),
});

/** The two fields: the length between the app's two numbers (`sessionSeconds`), said and not asked where they are the same, and the countdown. */
export const ClockFields = ({
	sessionSeconds: { min, max },
	clock,
	onChange,
}: {
	readonly sessionSeconds: Extract<ListedAppType, { readonly type: 'async' }>['sessionSeconds'];
	readonly clock: ClockTyped;
	readonly onChange: (clock: ClockTyped) => void;
}): ReactNode => (
	<>
		{min === max ? (
			<Text as="p" id="session-seconds">{`A session lasts ${max} seconds`}</Text>
		) : (
			<TextInput
				id="session-seconds"
				label="Session length, in seconds"
				description={`A whole number from ${min} to ${max}.`}
				value={clock.sessionSeconds}
				onChange={(sessionSeconds) => onChange({ ...clock, sessionSeconds })}
				width={240}
			/>
		)}
		<TextInput
			id="countdown-seconds"
			label="Countdown, in seconds"
			description={`From the opening of the room to the start of its session: a whole number from ${COUNTDOWN_SECONDS.min} to ${COUNTDOWN_SECONDS.max}.`}
			value={clock.countdownSeconds}
			onChange={(countdownSeconds) => onChange({ ...clock, countdownSeconds })}
			width={240}
		/>
	</>
);
