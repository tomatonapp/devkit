/** The locale the room page shows an app in, kept in the page's local storage, and the app's words of it. */
import { describe, expect, it } from 'vitest';
import type { RoomPageApp } from '../../../shared/room_page_data.ts';
import { directoryWordsOf, LOCALE_STORAGE_KEY, type LocaleStorage, localeDirectoryOf, localeOfLanguages, ROOM_PAGE_LOCALES, readLocale, roomWordsOf, wordsShownOf, writeLocale } from '../room_locale.ts';

/** English for en-US and en-GB, the default, and Japanese for ja-JP. */
const APP: RoomPageApp = {
	localeDirectories: { 'en-US': 'en', 'en-GB': 'en', 'ja-JP': 'ja' },
	defaultLocaleDirectory: 'en',
	directories: {
		en: { displayStrings: { app: 'Pick Up', agents: ['Careful'], config: {}, agentConfigs: [] }, appStrings: { take: 'takes' }, description: '# Pick Up' },
		ja: { displayStrings: { app: 'ピックアップ', agents: ['慎重'], config: {}, agentConfigs: [] }, appStrings: { take: '取る' }, description: '' },
	},
};

/** A storage in memory. */
const memoryStorage = (): LocaleStorage & { readonly items: Map<string, string> } => {
	const items = new Map<string, string>();
	return { items, getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, value) };
};

describe('the locales offered', () => {
	it("are the site's six, in its order", () => {
		expect(ROOM_PAGE_LOCALES).toEqual(['ja-JP', 'en-US', 'en-GB', 'fr-FR', 'de-DE', 'id-ID']);
	});

	it("are pointed to by the browser's languages: one offered, else one of the first language that has one, else en-US", () => {
		expect(localeOfLanguages(['es-ES', 'en-GB', 'ja-JP'])).toBe('en-GB');
		expect(localeOfLanguages(['es', 'ja', 'en'])).toBe('ja-JP');
		expect(localeOfLanguages(['es-ES'])).toBe('en-US');
		expect(localeOfLanguages([])).toBe('en-US');
	});
});

describe('the locale chosen', () => {
	it('is kept under its own key, and read back', () => {
		const storage = memoryStorage();
		writeLocale({ storage, locale: 'fr-FR' });
		expect([...storage.items]).toEqual([[LOCALE_STORAGE_KEY, 'fr-FR']]);
		expect(readLocale(storage)).toBe('fr-FR');
	});

	it('is none when nothing offered is kept, or there is no storage, or it refuses', () => {
		const storage = memoryStorage();
		expect(readLocale(storage)).toBeUndefined();
		storage.items.set(LOCALE_STORAGE_KEY, 'es-ES');
		expect(readLocale(storage)).toBeUndefined();
		expect(readLocale(undefined)).toBeUndefined();
		const refusing: LocaleStorage = {
			getItem: () => {
				throw new Error('refused');
			},
			setItem: () => {
				throw new Error('refused');
			},
		};
		expect(readLocale(refusing)).toBeUndefined();
		expect(() => writeLocale({ storage: refusing, locale: 'ja-JP' })).not.toThrow();
	});
});

describe("the app's words of a locale", () => {
	it("are its own directory's, with the locale they are of", () => {
		expect(localeDirectoryOf({ app: APP, locale: 'ja-JP' })).toBe('ja');
		expect(roomWordsOf({ app: APP, locale: 'ja-JP' })).toEqual({ displayStrings: { app: 'ピックアップ', agents: ['慎重'], config: {}, agentConfigs: [] }, appStrings: { take: '取る' }, locale: 'ja-JP' });
	});

	it("are the default directory's for a locale the app does not have, said to be of the first of the app's locales of it", () => {
		expect(localeDirectoryOf({ app: APP, locale: 'fr-FR' })).toBe('en');
		expect(roomWordsOf({ app: APP, locale: 'fr-FR' })).toEqual({ displayStrings: { app: 'Pick Up', agents: ['Careful'], config: {}, agentConfigs: [] }, appStrings: { take: 'takes' }, locale: 'en-US' });
	});

	it("are any words of its directories, and none for an app whose directories do not hold its default", () => {
		const words = { ...APP, directories: { en: 'English', ja: '日本語' } };
		expect(['ja-JP', 'fr-FR'].map((locale) => wordsShownOf({ app: words, locale }))).toEqual(['日本語', 'English']);
		expect(wordsShownOf({ app: { ...words, directories: {} }, locale: 'en-US' })).toBeUndefined();
	});

	it('hold the description of the same directory, and nothing for an app whose directories do not hold its default', () => {
		expect(directoryWordsOf({ app: APP, locale: 'en-GB' }).description).toBe('# Pick Up');
		expect(directoryWordsOf({ app: { ...APP, directories: {} }, locale: 'en-US' }).displayStrings.app).toBe('');
	});
});
