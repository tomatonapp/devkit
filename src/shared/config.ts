/**
 * What may be chosen for a session, of the app and of each agent, as the server
 * writes it and the pages read it. The form of each is that of
 * `@tomatonapp/tomaton-app`, which nothing of the browser imports.
 */

/** One field of a config: on or off, a whole number, or one of a few values. */
export type ConfigField =
	| { readonly name: string; readonly kind: 'boolean' }
	| { readonly name: string; readonly kind: 'integer'; readonly minimum: number; readonly maximum: number }
	| { readonly name: string; readonly kind: 'string'; readonly values: ReadonlyArray<string> };

/** What was chosen for a session, or for one agent actor of it: a value for each field, by its name. */
export type Config = Readonly<Record<string, boolean | number | string>>;

/** What may be chosen, in the order a form shows it, and what the form begins at. An app or an agent with nothing to choose has no fields. */
export type ChoosableConfig = { readonly fields: ReadonlyArray<ConfigField>; readonly defaultConfig: Config };

/** The name of each field of a config, and of each value of one that is a choice, in the words of one locale directory. */
export type ConfigNames = Readonly<Record<string, { readonly name: string; readonly values?: Readonly<Record<string, string>> }>>;

/** The names of the app's config, and of each agent's, in the order of their numbers, in the words of one locale directory. */
export type ConfigNamesOfApp = { readonly config: ConfigNames; readonly agentConfigs: ReadonlyArray<ConfigNames> };
