/** The description on the room page: which directory's text a locale is shown, the button that opens it, and the drawer with its pictures, rendered to HTML in Node under Astryx's theme. */
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { RoomPageApp } from '../../../../shared/room_page_data.ts';
import { DescriptionButton, DescriptionDrawer, descriptionOf } from '../description_drawer.tsx';

/** English for en-US and en-GB, the default, and Japanese for ja-JP, which has no description of its own. */
const APP: RoomPageApp = {
	localeDirectories: { 'en-US': 'en', 'en-GB': 'en', 'ja-JP': 'ja' },
	defaultLocaleDirectory: 'en',
	directories: {
		en: { displayStrings: { app: 'Pick Up', agents: [], config: {}, agentConfigs: [] }, appStrings: {}, description: '# Pick Up\n\nTake up to three cards.\n' },
		ja: { displayStrings: { app: 'ピックアップ', agents: [], config: {}, agentConfigs: [] }, appStrings: {}, description: '' },
	},
};

/** `element` as HTML, under the theme the pages are drawn in. */
const htmlOf = (element: ReactNode): string => renderToStaticMarkup(<Theme theme={neutralTheme}>{element}</Theme>);

describe('descriptionOf', () => {
	it("gives the text of the locale's own directory", () => {
		expect(descriptionOf({ app: APP, locale: 'en-GB' })).toBe('# Pick Up\n\nTake up to three cards.\n');
	});

	it("gives the default directory's for a locale the app does not have, and a directory's own even when it is empty", () => {
		expect(descriptionOf({ app: APP, locale: 'fr-FR' })).toBe('# Pick Up\n\nTake up to three cards.\n');
		expect(descriptionOf({ app: APP, locale: 'ja-JP' })).toBe('');
	});

	it('gives nothing for an app whose directories do not hold its default', () => {
		expect(descriptionOf({ app: { ...APP, directories: {} }, locale: 'en-US' })).toBe('');
	});
});

describe('DescriptionButton', () => {
	it('says whether the description is open', () => {
		expect(htmlOf(<DescriptionButton isOpen={false} onOpenChange={() => undefined} />)).toMatch(/<button [^>]*aria-expanded="false"[^>]*>.*Description<\/span>/u);
		expect(htmlOf(<DescriptionButton isOpen onOpenChange={() => undefined} />)).toContain('aria-expanded="true"');
	});
});

describe('DescriptionDrawer', () => {
	const html = htmlOf(
		<DescriptionDrawer
			description={'# Pick Up\n\nTake up to <b>three cards</b>.\n\n![The table](images/table.png)\n'}
			picturesAddress="http://localhost:5182/metadata/images/"
			isOpen={false}
			onOpenChange={() => undefined}
		/>,
	);

	it('is a dialog named Description, with a heading and a button that closes it', () => {
		expect(html).toMatch(/<dialog [^>]*aria-label="Description"/u);
		expect(html).toMatch(/<h2 [^>]*>Description<\/h2>/u);
		expect(html).toMatch(/<button [^>]*aria-label="Close"/u);
	});

	it("shows the text under the drawer's heading, and HTML in it as text", () => {
		expect(html).toContain('<h3>Pick Up</h3>');
		expect(html).toContain('<p>Take up to &lt;b&gt;three cards&lt;/b&gt;.</p>');
	});

	it("draws a picture of the app from the sandbox's address", () => {
		expect(html).toContain('<img src="http://localhost:5182/metadata/images/table.png" alt="The table" loading="lazy"/>');
	});
});
