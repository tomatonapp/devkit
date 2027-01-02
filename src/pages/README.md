# `devkit/src/pages/`: the devkit's pages

The devkit's pages are one program in the browser: React, TanStack Router, and Astryx for the look. Vite serves the same document at the address of each page (`index.html`, which loads `main.tsx`), and the router shows the page the address names and asks the server for its data. The package as a whole is in [`devkit/README.md`](../../README.md).

## Where things are

| Place | Holds |
|---|---|
| `main.tsx`, `page.css` | the pages' start: Astryx's stylesheets and theme, then what every page adds |
| `router.tsx`, `routeTree.gen.ts` | the router, and the route tree TanStack's generator writes |
| `routes/` | each route as a file: `__root.tsx`, `index.tsx` (`/`), `$appId/room/$roomId.tsx` (a room) |
| `page_loading.tsx`, `page_data_request.ts` | what the routes share: a page's data loaded or why not, and the request for it |
| `config_words.ts` | a field of a config and its value, in words |
| `room_list/` | the room list, and the form that opens a room |
| `room_page/` | a room: the bar, the frame, the controls, the configs, the locale, the description |

## The two pages

- **`/` is the room list**: the rooms, the latest first, each a link to its room with who takes part, and a form that opens a room with a person or an agent for each place. Root seeds are left empty to be drawn at random, or typed to start the same session again. An async app's form also asks how long the session lasts, or says it where the app has one length alone, and for the countdown (`room_list/clock_fields.tsx`).
- **The form asks for the configs** (`room_list/config_fields.tsx`): the app's, and under each place that is an agent that actor's own. A field that is on or off is a switch, a whole number is typed, with its range said, and a choice is a menu. Each begins at the defaults, one with no field is not drawn, and choosing another agent for a place begins that agent's anew. What is typed is sent as it is, for the proxy to refuse.
- **`/<app id>/room/<room id>` is a room**: a narrow bar of the devkit's own (`room_page/room_bar.tsx`), and under it the room, held by the session controller's hook (`useSessionController`, [`session-controller/README.md`](https://github.com/tomatonapp/session-controller/blob/main/README.md)) and drawn by the page: the frame, the controls (`room_page/session_controls.tsx`), the choice of locale and the description. Where something could be chosen, **Config**, beside the choice of locale, opens a drawer with the app's config and each agent actor's (`room_page/config_drawer.tsx`), which a room of either type has.
- Whose views are shown is in the address, as `?actor=<n>`: an actor's index, -1 for the audience, or -2 for the revealed views. While the session goes on, the menu offers each person and the audience. Once it is over, without the page being loaded again, it offers each agent too, in actor order with the people, and the revealed views, in a sync room only for an app that has them. Before that, the address of either shows the page's first viewer.
- **The menu says an actor by their number counted from 1**: a person by their name alone, which has it ("Actor 1"), an agent by the number and their name ("Actor 2: Scamp"). The index in the address is counted from 0.
- **An async room has a page of its own** (`room_page/async_room_page_view.tsx`), which the route chooses by the `type` of the room's data: the same bar, frame, sound switch, choice of locale and description, held by `useAsyncSessionController`. The countdown is over the frame until the first tick, and the bar says how much of the session is left, in whole seconds, and then each actor's score, or that the session failed.
- **An async session that is over is played back on the same page**, whether it ended in front of the person or was opened from the list: a row of controls (`room_page/async_playback_controls.tsx`) has Play or Pause, the time as a slider in whole seconds, and the time and the length. `useAsyncPlayback` of the session controller plays it, at the session's own pace, and its seconds are asked for 10 at a time as they are needed. The revealed view is played back as any viewer's.

## What holds here

- **The pages import nothing of Node's, Vite's, the server's or the artifacts'.** What they share with the server is in `src/shared/`.
- **Every page is drawn with Astryx**, as the site's are: `@astryxdesign/core` with its neutral theme. Where the theme has no icon, the devkit draws its own in the theme's style (`room_page/playback_icons.tsx`). No icon library is added.
- **`routeTree.gen.ts` is generated and committed, never edited.** Vite writes it when a route file changes, and `src/test/route_tree.test.ts` fails when it is out of date.
- **A loader gives why in words and never throws.** A page the router could not be given its data for says why, with a link back.
- **One page has one socket.** Whose views a page shows is fixed while it is shown: a link to another actor's views changes the address and the router shows the room page afresh, closing the socket of the one before. Two tabs are two people.
- **`?actor=<n>` is read in the room's route file and nowhere else** (`validateSearch`, `room_page/shown_actor.ts`). Nothing reads `window.location` for it, and the loader does not depend on it.
- **The locale is the page's** (`room_page/room_locale.ts`): the choice is kept in local storage under `tomaton.devkit.locale`, and the page hands the session controller the words of that locale's directory. The room list says the fields of a config in the same locale, and has no choice of its own. The names of the fields and of their choices are the app's, from its display strings; "On" and "Off" are the devkit's. The list of locales is a copy of the site's, since the devkit imports nothing of the site.
- **A person's action is sent as a request** (`room_page/action_request.ts`), and the room is followed over its socket (`socketRoomConnectionOf` of the session controller). In an async room the socket carries both (`asyncSocketRoomConnectionOf`), since an action may be sent at every tick.
- **The time left of an async session is counted on the page's clock** (`room_page/seconds_left.ts`), from the last time the room told: a room sends nothing while the view is as it was. While a session played back is paused or loading, it stands still.
- **An async room's page is drawn again up to 33 times a second**, so its bar and its controls are kept as they were drawn while nothing of them changed (`memo`).
- **The description is drawn with react-markdown** (`room_page/description/`). HTML an author wrote is shown as text; a picture is drawn only when it names a picture of the app; a link only when it leads to an absolute `https:` address, in a new tab. `@tomatonapp/devkit/description` exports `descriptionTreeOf`, which the apps' tests read their description with. The site keeps a copy of `Description`.
- **What the tools that drive the page in a browser read stays as it is**: the classes and ids of the controls, and the element `#room-page-data`, which holds the room page's data as JSON and which nothing on the page reads.
- **No page has a script written into it**: the pages' policy is `script-src 'self'`. Styles may be inline, since Vite puts the styles a script imports in `<style>` elements.
- **Each of the devkit's own stylesheets lays things out and leaves colours and type to the theme.** Every rule of `room_list.css` is under `.room-list`, since both pages' styles are on the one page.

## Vite

- **A devkit that runs from its sources** (a clone of it, or a copy linked as a workspace or by `npm link`): nothing is bundled. Vite's dev server serves the sources from `src/pages/`, its root, and turns each into what a browser runs as it is asked for. The session controller is read from its sources, by the condition `tomatonapp-sources` of its `exports`, which Vite is told when Node reads the session controller so; in a clone, where it is installed, from its build.
- What it may read is `pages/`, `shared/`, the session controller's sources, Astryx's packages and its own cache (`fs.allow` of `devkit/vite.config.ts`). Anything else, the server's sources included, is 403.
- Hot reload is Vite's socket, on the first port.
- **A devkit that runs from its build** reads no sources: `vite build`, which the package's build runs, writes the pages to `dist/built_pages/` with the same config, the session controller's built files bundled in, and Vite serves them as files (`startBuiltPages` of `src/pages_server.ts`), under the same policy, every page whole, with `/api/` passed on the same way. They do not reload.
- The tests do not read `vite.config.ts`: `devkit/vitest.config.ts` keeps vitest from it.

## Tests

The tests draw the pages through their routes on a history in memory, with an HTTP client made up for them (`test/test_pages.tsx`). The pages are also drawn on their own (`room_page/test/`, `room_list/test/`). A hook whose effects are tested is run by `test/draw_hook.ts`.
