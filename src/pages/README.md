# `devkit/src/pages/`: the devkit's pages

The devkit's pages are one program in the browser: React, TanStack Router, and Astryx for the look. Vite serves the same document at the address of each page (`index.html`, which loads `main.tsx`), and the router shows the page the address names and asks the server for its data. The package as a whole is in [`devkit/README.md`](../../README.md).

## Where things are

| Place | Holds |
|---|---|
| `main.tsx`, `page.css` | the pages' start: Astryx's stylesheets and theme, then what every page adds |
| `router.tsx`, `routeTree.gen.ts` | the router, and the route tree TanStack's generator writes |
| `routes/` | each route as a file: `__root.tsx`, `index.tsx` (`/`), `$appId/room/$roomId.tsx` (a room) |
| `page_loading.tsx`, `page_data_request.ts` | what the routes share: a page's data loaded or why not, and the request for it |
| `room_list/` | the room list, and the form that opens a room |
| `room_page/` | a room: the bar, the frame, the controls, the locale, the description |

## The two pages

- **`/` is the room list**: the rooms, the latest first, each a link to its room with who takes part, and a form that opens a room with a person or an agent for each place. Root seeds are left empty to be drawn at random, or typed to start the same session again.
- **`/<app id>/room/<room id>` is a room**: a narrow bar of the devkit's own (`room_page/room_bar.tsx`), and under it the room, held by the session controller's hook (`useSessionController`, [`session-controller/README.md`](https://github.com/tomatonapp/session-controller/blob/main/README.md)) and drawn by the page: the frame, the controls (`room_page/session_controls.tsx`), the choice of locale and the description.
- Whose views are shown is in the address, as `?actor=<n>`: a person's index, -1 for the audience, or -2 for the revealed views. The menu offers those only once the session is over, without the page being loaded again, and only for an app that has them; before that, the address shows the page's first viewer. An agent's views are not shown.

## What holds here

- **The pages import nothing of Node's, Vite's, the server's or the artifacts'.** What they share with the server is in `src/shared/`.
- **Every page is drawn with Astryx**, as the site's are: `@astryxdesign/core` with its neutral theme. Where the theme has no icon, the devkit draws its own in the theme's style (`room_page/playback_icons.tsx`). No icon library is added.
- **`routeTree.gen.ts` is generated and committed, never edited.** Vite writes it when a route file changes, and `src/test/route_tree.test.ts` fails when it is out of date.
- **A loader gives why in words and never throws.** A page the router could not be given its data for says why, with a link back.
- **One page has one socket.** Whose views a page shows is fixed while it is shown: a link to another actor's views changes the address and the router shows the room page afresh, closing the socket of the one before. Two tabs are two people.
- **`?actor=<n>` is read in the room's route file and nowhere else** (`validateSearch`, `room_page/shown_actor.ts`). Nothing reads `window.location` for it, and the loader does not depend on it.
- **The locale is the page's** (`room_page/room_locale.ts`): the choice is kept in local storage under `tomaton.devkit.locale`, and the page hands the session controller the words of that locale's directory. The list of locales is a copy of the site's, since the devkit imports nothing of the site.
- **A person's action is sent as a request** (`room_page/action_request.ts`), and the room is followed over its socket (`socketRoomConnectionOf` of the session controller).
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

The tests draw the pages through their routes on a history in memory, with an HTTP client made up for them (`test/test_pages.tsx`). The pages are also drawn on their own (`room_page/test/`, `room_list/test/`).
