/** The form of a config, the app's or one agent actor's, drawn from its fields and the app's own words for them. */
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { ReactNode } from 'react';
import type { SentConfig } from '../../shared/api_shapes.ts';
import type { Config, ConfigField, ConfigNames } from '../../shared/config.ts';
import { fieldInWords, valueInWords } from '../config_words.ts';

/** What the form holds of each field, by its name: whether it is on, a number as it is typed, or the value chosen. */
export type ConfigTyped = Readonly<Record<string, boolean | string>>;

/** The form as it opens, at `defaultConfig`. */
export const firstConfigTypedOf = (defaultConfig: Config): ConfigTyped => Object.fromEntries(Object.entries(defaultConfig).map(([name, value]) => [name, typeof value === 'number' ? String(value) : value]));

/** A whole number as it was typed: a number where it is written as one, and the text typed otherwise, so that the proxy refuses it in its own words. */
const wholeNumberOf = (written: string): number | string => (/^\s*-?\d+\s*$/u.test(written) ? Number(written) : written.trim());

/** What the request to open a room is sent for the form of `fields`, in their order. */
export const configSentOf = ({ fields, typed }: { readonly fields: ReadonlyArray<ConfigField>; readonly typed: ConfigTyped }): SentConfig =>
	Object.fromEntries(
		fields.map(({ name, kind }) => {
			const value = typed[name] ?? '';
			return [name, kind === 'integer' && typeof value === 'string' ? wholeNumberOf(value) : value];
		}),
	);

/** What one field is drawn from: the field, its id in the page, its names, what it holds, and what is told of a change. */
type ConfigFieldDrawn = {
	readonly field: ConfigField;
	readonly id: string;
	readonly names: ConfigNames;
	readonly value: boolean | string;
	readonly onChange: (value: boolean | string) => void;
};

/** One field: a switch, a number to type, or a choice. */
const ConfigFieldInput = ({ field, id, names, value, onChange }: ConfigFieldDrawn): ReactNode => {
	const { name } = field;
	const label = fieldInWords({ names, name });
	switch (field.kind) {
		case 'boolean':
			return <Switch id={id} label={label} value={value === true} onChange={onChange} />;
		case 'integer':
			return <TextInput id={id} label={label} description={`A whole number from ${field.minimum} to ${field.maximum}.`} value={String(value)} onChange={onChange} width={240} />;
		case 'string':
			return <Selector id={id} label={label} options={field.values.map((choice) => ({ value: choice, label: valueInWords({ names, name, value: choice }) }))} value={String(value)} onChange={onChange} width={240} />;
	}
};

/** The form of `fields`, whose inputs' ids begin with `id`, called `label` for who cannot see it; nothing where there is no field. */
export const ConfigFields = ({
	id,
	label,
	fields,
	names,
	typed,
	onChange,
}: {
	readonly id: string;
	readonly label: string;
	readonly fields: ReadonlyArray<ConfigField>;
	readonly names: ConfigNames;
	readonly typed: ConfigTyped;
	readonly onChange: (typed: ConfigTyped) => void;
}): ReactNode =>
	fields.length === 0 ? null : (
		<div id={id} className="config" role="group" aria-label={label}>
			{fields.map((field) => (
				<ConfigFieldInput
					key={field.name}
					field={field}
					id={`${id}-${field.name}`}
					names={names}
					value={typed[field.name] ?? ''}
					onChange={(value) => onChange({ ...typed, [field.name]: value })}
				/>
			))}
		</div>
	);
