/**
 * The locale the room page shows an app in, and the app's words of it,
 * which the page hands the session controller. The devkit offers the site's
 * six locales, a copy, since it imports nothing of the site, whatever
 * locales an app has: the one the person chose, kept in the page's local
 * storage, or before they chose, the one their browser's languages point
 * to. An app that does not have it is shown in its default locale
 * directory.
 */
import type { RoomWords } from '@tomatonapp/session-controller';
import { useCallback, useState } from 'react';
import type { AppWords, RoomPageApp, RoomPageLocaleDirectory } from '../../shared/room_page_data.ts';

/** The locales the room page offers, in the order they are offered: the site's. */
export const ROOM_PAGE_LOCALES = ['ja-JP', 'en-US', 'en-GB', 'fr-FR', 'de-DE', 'id-ID'] as const;
export type RoomPageLocale = (typeof ROOM_PAGE_LOCALES)[number];

/** The locale of a browser that says none of the offered ones. */
const DEFAULT_LOCALE: RoomPageLocale = 'en-US';

/** The key the chosen locale is kept under in the page's local storage. */
export const LOCALE_STORAGE_KEY = 'tomaton.devkit.locale';

/** The part of a page's storage the chosen locale is kept in. */
export type LocaleStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Whether `value` is one of the locales the room page offers. */
export const isRoomPageLocale = (value: unknown): value is RoomPageLocale => ROOM_PAGE_LOCALES.some((locale) => locale === value);

/** The language of `locale`, before its region, in small letters (`ja` of `ja-JP` and of `ja`). */
const languageOf = (locale: string): string => (locale.split('-')[0] ?? '').toLowerCase();

/** The offered locale `languages`, the browser's in order, point to: the first of them that is offered; or else the first offered whose language is the first of them that has one; or else the default. */
export const localeOfLanguages = (languages: ReadonlyArray<string>): RoomPageLocale => {
	const exact = languages.find(isRoomPageLocale);
	if (exact !== undefined) {
		return exact;
	}
	for (const language of languages.map(languageOf)) {
		const ofLanguage = ROOM_PAGE_LOCALES.find((locale) => languageOf(locale) === language);
		if (ofLanguage !== undefined) {
			return ofLanguage;
		}
	}
	return DEFAULT_LOCALE;
};

/** The locale kept in `storage`, or undefined when none is, what is kept is not offered, or the storage refuses to be read. */
export const readLocale = (storage: LocaleStorage | undefined): RoomPageLocale | undefined => {
	try {
		const kept = storage?.getItem(LOCALE_STORAGE_KEY);
		return isRoomPageLocale(kept) ? kept : undefined;
	} catch {
		return undefined;
	}
};

/** Writes `locale` in `storage` as the one the person chose; nothing when there is none, or it refuses. */
export const writeLocale = ({ storage, locale }: { readonly storage: LocaleStorage | undefined; readonly locale: RoomPageLocale }): void => {
	try {
		storage?.setItem(LOCALE_STORAGE_KEY, locale);
	} catch {
		// A browser that refuses storage keeps no choice.
	}
};

/** The directory of `app` whose words a person of `locale` is shown: the locale's own, or the default locale directory when the app does not have it. */
export const localeDirectoryOf = ({ app, locale }: { readonly app: AppWords<unknown>; readonly locale: string }): string =>
	(Object.hasOwn(app.localeDirectories, locale) ? app.localeDirectories[locale] : undefined) ?? app.defaultLocaleDirectory;

/** Which of the app's locales a person of `locale` is shown: the locale itself, or the first of the default locale directory's when the app does not have it. */
const shownLocaleOf = ({ app, locale }: { readonly app: RoomPageApp; readonly locale: string }): string => {
	if (Object.hasOwn(app.localeDirectories, locale)) {
		return locale;
	}
	return Object.keys(app.localeDirectories).find((other) => app.localeDirectories[other] === app.defaultLocaleDirectory) ?? locale;
};

/** What an app whose directories do not hold its default says: nothing. */
const NO_WORDS: RoomPageLocaleDirectory = { displayStrings: { app: '', agents: [], config: {}, agentConfigs: [] }, appStrings: {}, description: '' };

/** The words of `app` in the directory a person of `locale` is shown; undefined for an app whose directories do not hold its default. */
export const wordsShownOf = <DirectoryWords>({ app, locale }: { readonly app: AppWords<DirectoryWords>; readonly locale: string }): DirectoryWords | undefined =>
	app.directories[localeDirectoryOf({ app, locale })] ?? app.directories[app.defaultLocaleDirectory];

/** What `app` says in the directory a person of `locale` is shown, its description included. */
export const directoryWordsOf = ({ app, locale }: { readonly app: RoomPageApp; readonly locale: string }): RoomPageLocaleDirectory =>
	wordsShownOf({ app, locale }) ?? NO_WORDS;

/** The words the session controller is handed for a person of `locale`: its directory's display strings and app strings, and which of the app's locales they are. */
export const roomWordsOf = ({ app, locale }: { readonly app: RoomPageApp; readonly locale: string }): RoomWords => {
	const { displayStrings, appStrings } = directoryWordsOf({ app, locale });
	return { displayStrings, appStrings, locale: shownLocaleOf({ app, locale }) };
};

/** The page's local storage; none where there is no page (in Node), or where the browser refuses it. */
const pageStorageOf = (): LocaleStorage | undefined => {
	try {
		return typeof localStorage === 'undefined' ? undefined : localStorage;
	} catch {
		return undefined;
	}
};

/** The locale the person is shown, kept or pointed to by the browser's languages, and what chooses another and keeps it. */
export const useRoomPageLocale = (): readonly [RoomPageLocale, (locale: RoomPageLocale) => void] => {
	const [locale, setLocale] = useState(() => readLocale(pageStorageOf()) ?? localeOfLanguages(typeof navigator === 'undefined' ? [] : navigator.languages));
	const choose = useCallback((chosen: RoomPageLocale) => {
		writeLocale({ storage: pageStorageOf(), locale: chosen });
		setLocale(chosen);
	}, []);
	return [locale, choose];
};
