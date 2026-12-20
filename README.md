# `@tomatonapp/devkit`: the devkit

A tomaton app served and run on your own computer, the way the site runs it: rooms opened in the browser, a session taken part in among the app's agents through the app's own frontend, and a finished one played back.
Its command line proceeds a session from the terminal, and installing it brings every package an app is written with.

```sh
npm install github:tomatonapp/devkit
```

Changes from outside are not taken. A security problem is reported as [`SECURITY.md`](SECURITY.md) says.

The first sections are for people who make apps: the shortest way to an app in the browser, how to start the devkit, the time limits an app is held to, and the command line. "How the devkit works" is for people who change it. How an app is written is in [`tomaton-app`'s `docs/writing-an-app.md`](https://github.com/tomatonapp/tomaton-app/blob/main/docs/writing-an-app.md).

## From nothing to an app in the browser

1. In an empty folder of your own, install the devkit. npm fetches it and the packages it stands on (`tomaton`, `tomaton-app`, `session-service`, `session-controller`) from their repositories and builds each, which takes a minute or two:

   ```sh
   npm install github:tomatonapp/devkit
   ```

2. Write the app in a folder there, `my-app/`, as [`tomaton-app`'s guide](https://github.com/tomatonapp/tomaton-app/blob/main/docs/writing-an-app.md) says, and install in the same folder whatever its frontend imports (`npm install motion`, for example).
3. Check it, then build it into `my-app/dist/`, which is checked again before it is written, and check what was built:

   ```sh
   npx tomaton-validate my-app/schema/tomaton.json
   npx tomaton-app-build ./my-app
   npx tomaton-app-validate my-app/dist
   ```

4. Serve it, and open http://localhost:5181/:

   ```sh
   npx tomaton-app-run ./my-app
   ```

## Starting it

Installed in a folder of your own (`npm install github:tomatonapp/devkit`, "Building and installing" below), for an app given by its folder, or by its name under `tomaton-apps/` of the folder the command runs in:

```sh
npx tomaton-app-run <app name or folder>
```

This writes the app to its `dist/` folder and starts the devkit for it, under the name of the app's folder as its id. Then open http://localhost:5181/. While the command runs, each change you save is built again, and a reload of the page shows it.

To serve an app that is already written, give its folder and the app's id:

```sh
npx tomaton-devkit <app folder> <app id>
```

Both take `--port <n>`, `--sandbox-port <n>` and `--artifacts <folder>`, and the two options for time limits below. The rooms are kept in `artifacts/<app id>/` of the folder the command runs in unless `--artifacts` names another folder.

In the repository the packages are developed in, `npm run tomaton-apps:run -- <app name or folder>` and `npm run devkit -- <app folder> <app id>` run the same commands from their sources, from the repository's root.

## Time limits

| What | May take at most |
|---|---|
| The start of a session | 25 seconds |
| One scene | 25 seconds |
| An agent choosing its action | 20 seconds |

**Your app must keep to these limits.** The 25 seconds of a start and a scene come from Cloudflare, which runs the site:

- The site performs each scene in one database transaction, so a scene is kept whole or not at all.
- Cloudflare ends such a transaction after 30 seconds, and this cannot be raised.
- So the site stops a scene at 25 seconds, undoes it, and says what went wrong.

The 20 seconds of an agent are the site's own limit, shorter than a scene's.

The devkit holds your app to the same limits, so you find a slow app here, not after you upload it. When one is passed:

- A slow start starts no session.
- A slow scene ends the session, with "the scene took more than 25 seconds".
- A slow agent ends the session, with "the agent did not choose its action within 20 seconds".

Stay well under the limits: the site may compute more slowly than your computer.

`--scene-seconds <n>` makes the limit of a scene and a start shorter, from 1 to 25 seconds, and `--agent-seconds <n>` that of an agent, from 1 to 20, so you can see what happens when one is passed. They cannot make a limit longer. Anything else is refused, with exit code 2 and the reason.

`tomaton-start`, `tomaton-continue` and the other commands that proceed a session in the terminal have no time limit. So try your app on the devkit's pages too.

## The command line

The command line proceeds a session one action at a time, kept as a room between actions, so that a person can take part among agents from the terminal.

| Program | Does |
|---|---|
| `tomaton-start <json dir> <actor>... [--seed <root seeds>]` | starts a session as a room and proceeds it; with an agent as every actor it proceeds the whole session |
| `tomaton-continue <room id> <actor index> <action as JSON>` | submits a person's action for the scene the session is at, and proceeds the session once the scene is ready |
| `tomaton-view <room id> <actor index \| audience>` | prints one actor's `LiveSession` as JSON |
| `tomaton-record <room id>` | prints the record so far as JSON Lines, with the `secret` line last once the session is over |

In the repository the packages are developed in, `npm run tomaton:start -- ...` and the three others (`tomaton:continue`, `tomaton:view`, `tomaton:record`) run the same programs from their sources.

- Each takes `--artifacts <dir>`.
- `<json dir>` holds `tomaton.json` and `agents/<id>.json`: an app's `schema/` folder. Each `<actor>` is `person` or the id of an agent there, in actor order; an id may be given more than once.
- `--seed` gives the root seeds every seed of the session is cut from: whole numbers from 0 to 2^32 - 1, separated by commas, four for each seed (the session's, the order's, then each actor's), so `4 × (2 + actors)` of them. The same agents and root seeds give the same session again. Without it the root seeds are drawn at random.
- The first line printed says `root seeds given` or `root seeds drawn at random`, never the seeds, which stay in the room's database while the session goes on.
- A finished session is given again by the `secret` line of its record.
- Exit codes: 0 when the session is where it was asked to be; 1 when a file is not valid, something was refused or the session failed; 2 when the command was not understood.
- A session that fails as it is proceeded is kept all the same, with what was applied and the `failed` line. One that cannot be started keeps nothing.
- No command has a time limit: a scene or an agent that goes round without end is stopped by `MAX_TRANSITIONS_TAKEN` alone.
- An app's sessions are kept as rooms and in no folder of the app.
- `tomaton-continue` tells no open page: it is not the devkit's server.

## Where the rooms are kept

Each room, opened on the pages or by `tomaton-start`, is kept as an **artifact**: a folder with its session in a SQLite file, at `<artifact directory>/<app id>/<room id>/`. The artifact directory is `artifacts/` of the folder the command runs in, which `npm run` makes the folder of its `package.json`, unless `--artifacts` names another. A room whose files no longer fit the devkit is refused as unreadable, and may be deleted. [`src/artifacts/README.md`](src/artifacts/README.md) has the rest.

## How the devkit works

`@tomatonapp/devkit` serves an app on this computer as the site serves one. It is given the path of an app (an app's `dist/`), the app's id and the artifact directory, and keeps the app's rooms there as artifacts. It keeps a session with `@tomatonapp/session-service` and proceeds it in `src/session_in_database.ts`, checks an app with `@tomatonapp/tomaton-app`, and puts the session controller on its room page. It knows nothing of how a frontend is built: its command that runs an app (`src/cli/run_app.ts`) has `@tomatonapp/tomaton-app` build it.

More, each beside its code: [`src/pages/README.md`](src/pages/README.md) (the pages), [`src/server/proxy/README.md`](src/server/proxy/README.md) (the proxy and the rooms' sockets) and [`src/artifacts/README.md`](src/artifacts/README.md) (a room kept as an artifact, and the command line). The frame the devkit serves is in [`tomaton-app`'s `docs/frame.md`](https://github.com/tomatonapp/tomaton-app/blob/main/docs/frame.md).

### Where things are

| Place | Holds | May import |
|---|---|---|
| `src/pages/` | the browser's code, Vite's root: the pages, the routes as files, the requests | nothing of Node's, Vite's, the server's or the artifacts' |
| `src/server/` | Node's code with Effect: the `/api/` addresses, the sandbox, the proxy, the pages' data | nothing of the pages', React's, TanStack's or Vite's |
| `src/shared/` | what the server writes and the pages read: every `/api/` address spelled once (`api_addresses.ts`), the shapes that go over them (`api_shapes.ts`), the pages' data | only Effect and the session controller's types |
| `src/artifacts/` | a room kept as an artifact | none of the three above |
| `src/cli/` | the command lines, each a program (`bin`) | |
| `src/session_in_database.ts` | a session opened in a database and proceeded, an entry of its own: `@tomatonapp/devkit/session-in-database` | |
| `src/start_devkit.ts`, `src/pages_server.ts`, `src/index.ts` | the top, which starts the server and then Vite | |

`src/test/index.test.ts` checks what each part imports, and that the source imports nothing of `@tomatonapp/tomaton` (a devDependency, for the tests). The pages and `shared/` are type-checked a second time without Node's types (`tsconfig.pages.json`).

### Two ports

- **5181** is Vite (`pages_server.ts`). It serves the devkit's own pages and passes every address under `/api/` on, a room's socket included, to the devkit's server, which listens on a free port nothing else is told of. A devkit that runs from its sources has Vite's dev server serve the pages' sources, with hot reload; an installed one has Vite serve the pages its build wrote, as files ([`src/pages/README.md`](src/pages/README.md), "Vite").
- **5182** is the sandbox (`server/sandbox/sandbox.ts`). It serves the frame's page of the app's frontend, and the pictures of the app's description (`GET /metadata/images/<name>.png`), since a file an author made is never served under the site's own address.
- The pages' policy lets their frame hold the second port and nothing else. Vite sends it with each response, and sends a page whole, never 304: a 304 carries no headers and would leave a browser with the policy of a page it kept.

### The server

- The `/api/` addresses and the sandbox are each Effect's HTTP server for Node. Their routes are listed in one place, `server/server.ts` (`API_ROUTES`, `SANDBOX_ROUTES`); anything else is 404.
- A route reads what it needs of the request and writes a `DevkitResponse` (`server/response.ts`: a status, headers and a body, as data), worked out by an Effect that can be run without a server.
- What a page sends is read with schemas (`server/proxy/proxy.ts`), failing with `InvalidRequest`.
- **A room's calls stand in line** (`inLine` of `server/proxy/open_sessions.ts`), each started once the one before it has ended, and each run to its end even when its request goes away: opening the room, an action with the session proceeded after it and its listeners told, a socket's reading of the whole session with its joining the room, and every other read of the session. So a socket has a scene either in the whole session it read when it joined or told to it after, never neither and never both. [`src/server/proxy/README.md`](src/server/proxy/README.md) says why a line is needed.
- The app is read and checked again for every page (`server/served_app.ts`), so an app written afresh shows on the next reload.
- Until Vite listens the server responds with 503. A port that cannot be had fails the start, having stopped what had started. On stopping, the server tells every open socket that it goes away (1001) before it waits for its connections.

### A session in a database

`src/session_in_database.ts` holds a session and its agent actors together (`SessionInDatabase`: `{ database, service, agentActorServices, timeLimits }`).

- `openSessionInDatabase` opens the session with each agent actor in one transaction; `resumeSessionInDatabase` resumes them. Each is given the time limits (`TimeLimits`: a scene's milliseconds, which the start is held to too, and an agent's question's), or none.
- `proceedSession` proceeds the session as far as its agents take it: each agent actor yet to submit chooses its action and submits it, in actor order; a ready scene is performed; it stops when the scene waits for people alone or the session is over. An agent that fails ends the session in failure. Each call is one transaction.
- **Given time limits, each call that runs the tomaton or an agent is held to its time** (`inTransactionWithinTime`): it runs in a transaction that may pause, `BEGIN` to `COMMIT` on the session's database, pausing every 256 operations so that the time is heard, and once the time has passed it is stopped at a pause and rolled back, keeping nothing. One expression is never cut short. A start past its time keeps nothing (`StartTookTooLong`); a scene past its own ends the session in failure, of the tomaton ("the scene took more than 25 seconds"), and an agent's action past its own, of its actor ("the agent did not choose its action within 20 seconds"), each in a transaction of its own. The words say the time and name no state, and the room's page shows them in its bar.
- **The limits are the site's**: on the site each call is one transaction that may pause, which Cloudflare ends after 30 seconds, so the site stops a start or a scene at 25 to roll it back and say why, and an agent's question at 20, a limit of its own. The devkit holds an app to the same seconds, so an author meets them here first.
- **Given none, it waits as long as an advance takes**, which `MAX_TRANSITIONS_TAKEN` bounds, in `inTransaction`, with no pause added: the command line, and a session kept in memory. Neither the app nor the session service knows of a time.
- It runs in the devkit's own process, after a session is started and after each action that made a scene ready.
- The apps' tests, and a tool that proceeds a series of sessions, proceed whole sessions among agents with it, on a database in memory, with no time limit.

### Its options

- `tomaton-devkit <app dir> <app id> [--artifacts <dir>] [--port <n>] [--sandbox-port <n>] [--agent-seconds <n>] [--scene-seconds <n>]` starts it (`npm run devkit -- ...` in the repository the packages are developed in). `tomaton-app-run <app name or folder>` (`npm run tomaton-apps:run -- ...` there) builds an app and starts it, and takes the same options but the app and the app id.
- **The devkit always holds a room's session to the site's limits**: 25 seconds for a scene and for the start of a session, and 20 for an agent's question (`DEFAULT_TIME_LIMITS` of `src/start_devkit.ts`, which is also the most an option may ask). **`--scene-seconds` and `--agent-seconds` only make a limit shorter**, each a whole number of seconds, from 1 to 25 for a scene and from 1 to 20 for an agent; anything else is refused with 2 and the reason, by `src/cli/devkit.ts` and `src/cli/run_app.ts` alike, both from `DEFAULT_TIME_LIMITS`. The start of a session is held to the scene's. The commands that proceed a session from the terminal (`tomaton-start` and the others) take no such option and have no limit.

### Building and installing

- **The package is built to JavaScript and type declarations**, in `dist/`, which git ignores: `npm run build` runs TypeScript over `src/` without its tests and its pages (`tsc -p tsconfig.build.json`, which rewrites the `.ts` of each relative import to `.js`), and then `vite build`, which writes the pages to `dist/built_pages/`. `prepare` runs it, so npm builds the package when it installs it from git, and a clone is built by `npm install`. Node runs no `.ts` file inside `node_modules`, so an installed devkit runs what was built, and serves its built pages.
- The entry `description` (`src/pages/room_page/description/description_tree.ts`) is built with the rest, since it runs in Node. An installed package holds `dist/` alone (`files`).
- **Each entry of `exports` names the built files, and the sources under the condition `tomatonapp-sources`**, which a linked copy (a workspace, or `npm link`) is resolved with, so it runs from its sources with no build between an edit and its effect ([`tomaton`'s `docs/architecture.md`](https://github.com/tomatonapp/tomaton/blob/main/docs/architecture.md) says how each tool is told). A tool that is not told it reads `dist/`, which is out of date or missing; `src/test/index.test.ts` checks that every package the devkit imports is read from its sources where it is linked, and from its build where it is installed.
- **It names the other packages by their repositories** (`"@tomatonapp/tomaton-app": "github:tomatonapp/tomaton-app"`, and so on), so that `npm install github:tomatonapp/devkit` in an empty folder fetches and builds them all.
- **Its programs** (`bin`): `tomaton-devkit` and `tomaton-app-run`, which serve an app ("Starting it"), and `tomaton-start`, `tomaton-continue`, `tomaton-view` and `tomaton-record`, which proceed a session ("The command line"). Each prints its own name in its usage line. Installed, they run the built `cli/`; in the repository the packages are developed in, the root's `npm run` commands run their sources.

### Tests

- In a clone, `npm install` installs the other packages from their repositories and builds the devkit, and `npm run lint`, `npm run typecheck` and `npm test` are its three checks, which `.github/workflows/check.yml` runs on every push.
- Its tests run the server on free ports with Pick Up's app, the small app of `tomaton-app/`'s tests, from `@tomatonapp/tomaton-app/test` (`src/test/test_app.ts`), and its sessions with Pick Up and its agent, from `@tomatonapp/tomaton/test`. Every source file has a test file in a `test` folder beside it, and the conventions of [`tomaton`'s `CONVENTIONS.md`](https://github.com/tomatonapp/tomaton/blob/main/CONVENTIONS.md) hold here.
- `src/test/messages_agree.test.ts` checks that an app's generated frontend types and the session controller's messages say the same, and that the session service's `LiveSession` fits the session controller's.
- `src/test/start_devkit.test.ts` runs the whole devkit and opens rooms' sockets through Vite.
- The artifacts' and the command line's tests compare what was kept with a session proceeded straight through in memory.
