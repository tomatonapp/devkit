/** The form of a config: what it opens with, what is sent for it, and how each kind of field is drawn. */
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ConfigField } from '../../../shared/config.ts';
import { ConfigFields, configSentOf, firstConfigTypedOf } from '../config_fields.tsx';

const FIELDS: ReadonlyArray<ConfigField> = [
	{ name: 'audience', kind: 'string', values: ['everyone', 'nobody'] },
	{ name: 'answering', kind: 'boolean' },
	{ name: 'handSize', kind: 'integer', minimum: 5, maximum: 10 },
];
const NAMES = {
	audience: { name: 'The audience sees', values: { everyone: 'Everyone', nobody: 'Nobody' } },
	answering: { name: 'A draw may be answered' },
	handSize: { name: 'Cards in a hand' },
};
const DEFAULT_CONFIG = { handSize: 7, answering: true, audience: 'nobody' };

describe('firstConfigTypedOf and configSentOf', () => {
	it('open the form at the defaults, and send them as they are, in the order of the fields', () => {
		const typed = firstConfigTypedOf(DEFAULT_CONFIG);
		expect(typed).toEqual({ handSize: '7', answering: true, audience: 'nobody' });
		expect(JSON.stringify(configSentOf({ fields: FIELDS, typed }))).toBe('{"audience":"nobody","answering":true,"handSize":7}');
	});

	it('send a number where one is written, and the text typed otherwise, for the proxy to refuse', () => {
		const sentFor = (handSize: string) => configSentOf({ fields: FIELDS.slice(2), typed: { handSize } });
		expect([' 8 ', '-1', '1.5', ''].map(sentFor)).toEqual([{ handSize: 8 }, { handSize: -1 }, { handSize: '1.5' }, { handSize: '' }]);
	});
});

describe('ConfigFields', () => {
	const htmlOf = (fields: ReadonlyArray<ConfigField>): string =>
		renderToString(
			<Theme theme={neutralTheme}>
				<ConfigFields id="app-config" label="Config of the app" fields={fields} names={NAMES} typed={firstConfigTypedOf(DEFAULT_CONFIG)} onChange={() => undefined} />
			</Theme>,
		);

	it("draws a choice, a switch and a number, each in the app's words, at the defaults", () => {
		const html = htmlOf(FIELDS);
		expect(html).toMatch(/The audience sees.*?<button id="app-config-audience" [^>]*role="combobox"[^>]*><span [^>]*>Nobody<\/span>/u);
		expect(html).toMatch(/<input (?=[^>]*role="switch")(?=[^>]*checked="")/u);
		expect(html).toContain('A draw may be answered');
		expect(html).toMatch(/Cards in a hand.*?A whole number from 5 to 10\..*?<input [^>]*id="app-config-handSize" [^>]*value="7"/u);
	});

	it('draws nothing where there is no field', () => {
		expect(htmlOf([])).not.toContain('app-config');
	});
});
