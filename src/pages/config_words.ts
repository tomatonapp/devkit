/** A config in words: the app's own, from its display strings, for its fields and the values of its choices, and the devkit's for on and off. */
import type { ConfigNames } from '../shared/config.ts';

/** The devkit's words for a field that is on or off. */
const ON = 'On';
const OFF = 'Off';

/** What `names` call the field `name`; its own name where they have none, as of an app changed since the room was opened. */
export const fieldInWords = ({ names, name }: { readonly names: ConfigNames; readonly name: string }): string => names[name]?.name ?? name;

/** `value` of the field `name` in words: on or off, a number as it is, and a choice as `names` call it. */
export const valueInWords = ({ names, name, value }: { readonly names: ConfigNames; readonly name: string; readonly value: boolean | number | string }): string => {
	if (typeof value === 'boolean') {
		return value ? ON : OFF;
	}
	return names[name]?.values?.[value] ?? String(value);
};
