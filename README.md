# `@tomatonapp/devkit`: the devkit

Where a tomaton app is made. Cloned, it holds your apps and the examples, the libraries an app is written with, and the commands that check, build and serve one. It serves an app on your own computer the way the site runs it: rooms opened in the browser, a session taken part in among the app's agents through the app's own frontend, and a finished one played back. Its command line proceeds a session from the terminal.

```sh
git clone https://github.com/tomatonapp/devkit.git
```

Changes from outside are not taken. A security problem is reported as [`SECURITY.md`](SECURITY.md) says.

The first sections are for people who make apps: the shortest way to an app in the browser, what to hand an AI that writes one, how to start the devkit, the time limits an app is held to, and the command line. "How the devkit works" is for people who change it. What an app holds is in [`tomaton-app`'s README](https://github.com/tomatonapp/tomaton-app/blob/main/README.md).

## From nothing to an app in the browser

1. Clone the devkit and install what it stands on, with Node 24 or later, which runs the devkit's TypeScript sources as they are. npm fetches the packages (`tomaton`, `tomaton-app`, `session-service`, `session-controller`) from their repositories and builds each, then builds the devkit, which takes a minute or two:

   ```sh
   git clone https://github.com/tomatonapp/devkit.git
   cd devkit
   npm install
   ```

2. Clone the examples into `example-apps/`, run one, and open http://localhost:5181/:

   ```sh
   git clone https://github.com/tomatonapp/example-apps.git example-apps
   npm run tomaton-apps:run -- penguin-floe
   ```

   `clover-hour` in place of `penguin-floe` runs the other example.

3. Make your own app in `tomaton-apps/<name>/`, a folder you make (`mkdir -p tomaton-apps/<name>`), since a new clone has no `tomaton-apps/`, laid out as [`tomaton-app`'s README](https://github.com/tomatonapp/tomaton-app/blob/main/README.md#the-files) says, its viewer in `fe/view/`. The folder's name is the app's id, and the name the commands find it by.
4. Type-check it, run its tests, build it into `tomaton-apps/<name>/dist/`, which is checked again before it is written, check what was built, and serve it:

   ```sh
   npm run tomaton-apps:typecheck -- <name>
   npm run tomaton-apps:test -- <name>
   npm run tomaton-apps:build -- <name>
   npm run tomaton-app:validate -- tomaton-apps/<name>/dist
   npm run tomaton-apps:run -- <name>
   ```

## Your apps and the examples

- **Your apps are kept in `tomaton-apps/`** of the clone, each in a folder of its own, and the examples in `example-apps/`, a clone of [`tomatonapp/example-apps`](https://github.com/tomatonapp/example-apps). Git passes over both, so the devkit's own files stay as they were, and `git pull` brings a newer devkit without touching an app.
- **An app is found by its name in both folders**, at any depth. A name that two apps have, in one folder or across the two, is refused as several, so a new app takes a name no example has.
- **The devkit carries the libraries an app's frontend and tests import**: React and React DOM, Motion, Three with its types, Phaser, and Vitest. A library an app needs beside these is installed in the clone (`npm install <library>`), which adds it to the devkit's `package.json`: a change of your own, kept when you pull a newer devkit.
- **An app's tests proceed whole sessions among its agents** with the devkit's own entries, `@tomatonapp/devkit/session-in-database` and `@tomatonapp/devkit/description`, imported by the package's name from inside the clone ("Building, and a newer devkit").
- `npm run tomaton-apps:test` and `npm run tomaton-apps:typecheck` reach the apps of both folders; the devkit's own checks (`npm run lint`, `npm run typecheck`, `npm test`) leave both folders alone, so a clone with apps in it passes them.

## Writing an app with an AI

An AI can write an app in a clone, given:

- this README;
- [`tomaton-app`'s README](https://github.com/tomatonapp/tomaton-app/blob/main/README.md): what each file of an app holds, with a whole app as an example, its checks, its agents and its frame; and [`tomaton`'s README](https://github.com/tomatonapp/tomaton/blob/main/README.md): the definition, its expressions and its limits. A clone holds both after `npm install`, as `node_modules/@tomatonapp/tomaton-app/README.md` and `node_modules/@tomatonapp/tomaton/README.md`;
- the format's spec, as JSON Schema files, in `node_modules/@tomatonapp/tomaton-app/spec/`: the three files of `schema/` that hold rules (`main.json`, `init.json` and an agent's `agent.json`), the manifest and the display strings;
- the examples, `example-apps/penguin-floe/` and `example-apps/clover-hour/`: apps with their agents, their frontends and their tests, written as the guide says; in Penguin Floe one actor is active at a time, and in Clover Hour every actor sends an action in every scene.

It checks its work with the commands of "From nothing to an app in the browser", step 4.

## Starting it

From the clone's folder, for an app given by its name, under `tomaton-apps/` or `example-apps/`, or by its folder:

```sh
npm run tomaton-apps:run -- <app name or folder>
```

This writes the app to its `dist/` folder and starts the devkit for it, under the name of the app's folder as its id. Then open http://localhost:5181/. While the command runs, each change you save is built again, and a reload of the page shows it.

To serve an app that is already written, give its folder and the app's id:

```sh
npm run devkit -- <app folder> <app id>
```

Both take `--port <n>`, `--sandbox-port <n>` and `--artifacts <folder>`, and the two options for time limits below. A folder is meant from where the command is typed. The rooms are kept in `artifacts/<app id>/` of the clone unless `--artifacts` names another folder.

| Command | Does |
|---|---|
| `npm run tomaton-apps:run -- <app name or folder>` | builds an app and serves it, and builds it again on each change |
| `npm run devkit -- <app folder> <app id>` | serves an app already built |
| `npm run tomaton-apps:build -- <app name or folder>` | builds an app and writes it to its `dist/`, checked first |
| `npm run tomaton-apps:typecheck -- [<app name or folder>...]` | type-checks the apps given, or every folder under `tomaton-apps/` and `example-apps/` that has a `tsconfig.json`, each with its own |
| `npm run tomaton-apps:test -- [<filter>...]` | runs the apps' tests, in both folders; a filter keeps the test files whose path holds it, such as an app's name |
| `npm run tomaton-app:validate -- <dir>...` | checks a folder as an app, such as an app's `dist/` |
| `npm run tomaton-app:types -- <dir> <out file>` | writes an app's frontend types |
| `npm run tomaton:start -- ...` and the three others | proceed a session from the terminal ("The command line") |

## Time limits

| What | May take at most |
|---|---|
| The start of a session | 3 seconds |
| One scene | 3 seconds |
| An agent choosing its action | 3 seconds |

**Your app must keep to these limits.** They are the site's, and they are there because everyone in a room waits for the slowest: a scene is performed only once each agent has chosen its action.

The devkit holds your app to the same limits, so you find a slow app here, not after you upload it. When one is passed:

- A slow start starts no session.
- A slow scene ends the session, with "the scene took more than 3 seconds".
- A slow agent ends the session, with "the agent did not choose its action within 3 seconds".

The site tries a slow scene or a slow agent up to 3 times more before it ends the session, in case its computer was busy. The devkit does not, so that you see the problem at once. Do not count on those tries: an agent that is slow by its own work is slow each time.

**Stay well under the limits**, since the site may compute more slowly than your computer: an agent that chooses its action within a quarter of a second here has room to spare.

`--scene-seconds <n>` makes the limit of a scene and a start shorter, and `--agent-seconds <n>` that of an agent, each from 1 to 3 seconds, so you can see what happens when one is passed. They cannot make a limit longer. Anything else is refused, with exit code 2 and the reason.

`npm run tomaton:start`, `npm run tomaton:continue` and the other commands that proceed a session in the terminal have no time limit. So try your app on the devkit's pages too.

## The command line

The command line proceeds a session one action at a time, kept as a room between actions, so that a person can take part among agents from the terminal.

| Command | Does |
|---|---|
| `npm run tomaton:start -- <app folder> <actor>... [--seed <root seeds>]` | starts a session as a room and proceeds it; with an agent as every actor it proceeds the whole session |
| `npm run tomaton:continue -- <room id> <actor index> <action as JSON>` | submits a person's action for the scene the session is at, and proceeds the session once the scene is ready |
| `npm run tomaton:view -- <room id> <actor index \| audience \| revealed>` | prints one actor's `LiveSession` as JSON; `revealed`, everything, once the session is over and if the app has revealed views |
| `npm run tomaton:record -- <room id>` | prints the record so far as JSON Lines, with the `secret` line last once the session is over |

- Each takes `--artifacts <dir>`.
- `<app folder>` is an app's folder, whose name is the app's id. Only its `manifest.json` and its `schema/` are read, and checked each time, so an app can be run before it has words or a frontend. Each `<actor>` is `person`, or the number of an agent (`0` for `schema/agents/0/`), in actor order; a number may be given more than once. There are as many actors as the manifest says the app takes, or the session is refused.
- `--seed` gives the root seeds every seed of the session is cut from: whole numbers from 0 to 2^32 - 1, separated by commas, four for each seed (the session's, the order's, then each actor's), so `4 × (2 + actors)` of them. The same agents and root seeds give the same session again. Without it the root seeds are drawn at random.
- The first line printed says `root seeds given` or `root seeds drawn at random`, never the seeds, which stay in the room's database while the session goes on.
- A finished session is given again by the `secret` line of its record.
- Exit codes: 0 when the session is where it was asked to be; 1 when a file is not valid, something was refused or the session failed; 2 when the command was not understood.
- A session that fails as it is proceeded is kept all the same, with what was applied and the `failed` line. One that cannot be started keeps nothing.
- No command has a time limit: a scene or an agent that goes round without end is stopped once it has gone through 10,000 states.
- An app's sessions are kept as rooms and in no folder of the app.
- `tomaton:continue` tells no open page: it is not the devkit's server.

## Where the rooms are kept

Each room, opened on the pages or by `npm run tomaton:start`, is kept as an **artifact**: a folder with its session in a SQLite file, at `<artifact directory>/<app id>/<room id>/`. The artifact directory is `artifacts/` of the folder the command runs in, which `npm run` makes the clone's, the folder of its `package.json`, unless `--artifacts` names another. Git passes over it. A room whose files no longer fit the devkit is refused as unreadable, and may be deleted. [`src/artifacts/README.md`](src/artifacts/README.md) has the rest.

## How the devkit works

`@tomatonapp/devkit` serves an app on this computer as the site serves one. It is given the path of an app (an app's `dist/`), the app's id and the artifact directory, and keeps the app's rooms there as artifacts. It keeps a session with `@tomatonapp/session-service` and proceeds it in `src/session_in_database.ts`, checks an app with `@tomatonapp/tomaton-app`, and puts the session controller on its room page. It knows nothing of how a frontend is built: its command that runs an app (`src/cli/run_app.ts`) has `@tomatonapp/tomaton-app` build it.

**The devkit is the one that validates the app it runs**, which was never uploaded: the session service trusts the app it is given. A page has the whole app checked (`server/served_app.ts`), and a session that is started its manifest and its `schema/` (`src/artifacts/session_files.ts`), each with the file and the path of what is wrong.

More, each beside its code: [`src/pages/README.md`](src/pages/README.md) (the pages), [`src/server/proxy/README.md`](src/server/proxy/README.md) (the proxy and the rooms' sockets) and [`src/artifacts/README.md`](src/artifacts/README.md) (a room kept as an artifact, and the command line). The frame the devkit serves is in [`tomaton-app`'s README, "The frame"](https://github.com/tomatonapp/tomaton-app/blob/main/README.md#the-frame).

### Where things are

| Place | Holds | May import |
|---|---|---|
| `src/pages/` | the browser's code, Vite's root: the pages, the routes as files, the requests | nothing of Node's, Vite's, the server's or the artifacts' |
| `src/server/` | Node's code with Effect: the `/api/` addresses, the sandbox, the proxy, the pages' data | nothing of the pages', React's, TanStack's or Vite's |
| `src/shared/` | what the server writes and the pages read: every `/api/` address spelled once (`api_addresses.ts`), the shapes that go over them (`api_shapes.ts`), the pages' data | only Effect and the session controller's types |
| `src/artifacts/` | a room kept as an artifact | none of the three above |
| `src/cli/` | the command lines, each run by a command of `package.json` (`npm run devkit`, `npm run tomaton-apps:run`, `npm run tomaton:start`, …) | |
| `src/session_in_database.ts` | a session opened in a database and proceeded, an entry of its own: `@tomatonapp/devkit/session-in-database` | |
| `src/start_devkit.ts`, `src/pages_server.ts`, `src/index.ts` | the top, which starts the server and then Vite | |

`src/test/index.test.ts` checks what each part imports, and that the source imports nothing of `@tomatonapp/tomaton`: a session is the session service's, and an app `@tomatonapp/tomaton-app`'s. The pages and `shared/` are type-checked a second time without Node's types (`tsconfig.pages.json`).

### Two ports

- **5181** is Vite (`pages_server.ts`). It serves the devkit's own pages and passes every address under `/api/` on, a room's socket included, to the devkit's server, which listens on a free port nothing else is told of. A devkit that runs from its sources, as in a clone, has Vite's dev server serve the pages' sources, with hot reload; one that runs from its build has Vite serve the pages the build wrote, as files ([`src/pages/README.md`](src/pages/README.md), "Vite").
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

- `openSessionInDatabase` is given the app, as the JSON of its `main.json`, `init.json` and `initial-context.json`, and the agent of each actor, as the JSON of its two files, or none for a person. It validates nothing. It opens the session with each agent actor in one transaction; `resumeSessionInDatabase` resumes them. Each is given the time limits (`TimeLimits`: a scene's milliseconds, which the start is held to too, and an agent's question's), or none.
- `proceedSession` proceeds the session as far as its agents take it: each agent actor yet to submit chooses its action and submits it, in actor order; a ready scene is performed; it stops when the scene waits for people alone or the session is over. An agent whose rules fail, or whose action does not fit the app's `Action`, a limit of it included, ends the session in failure at once, keeping nothing of what it computed. Each call is one transaction.
- **Given time limits, each call that runs the tomaton or an agent is held to its time** (`inTransactionWithinTime`): it runs in a transaction that may pause, `BEGIN` to `COMMIT` on the session's database, pausing every 256 operations so that the time is heard, and once the time has passed it is stopped at a pause and rolled back, keeping nothing. One expression is never cut short. A start past its time keeps nothing (`StartTookTooLong`); a scene past its own ends the session in failure, of the tomaton ("the scene took more than 3 seconds"), and an agent's action past its own, of its actor ("the agent did not choose its action within 3 seconds"), each in a transaction of its own. The words say the time and name no state, and the room's page shows them in its bar.
- **The limits are the site's**: 3 seconds each for a start, a scene and an agent's question, so an author meets them here first. The site tries a slow scene or question up to 3 times more before it ends the session; the devkit tries nothing again, so that an author sees at once what is too slow.
- **Given none, it waits as long as an advance takes**, which the session service's limit of 10,000 states bounds, in `inTransaction`, with no pause added: the command line, and a session kept in memory. Neither the app nor the session service knows of a time.
- It runs in the devkit's own process, after a session is started and after each action that made a scene ready.
- The apps' tests, and a tool that proceeds a series of sessions, proceed whole sessions among agents with it, on a database in memory, with no time limit.

### Its options

- `npm run devkit -- <app dir> <app id> [--artifacts <dir>] [--port <n>] [--sandbox-port <n>] [--agent-seconds <n>] [--scene-seconds <n>]` starts it. `npm run tomaton-apps:run -- <app name or folder>` builds an app and starts it, and takes the same options but the app and the app id.
- **The devkit always holds a room's session to the site's limits**: 3 seconds each for a scene, the start of a session and an agent's question (`DEFAULT_TIME_LIMITS` of `src/start_devkit.ts`, which is also the most an option may ask). **`--scene-seconds` and `--agent-seconds` only make a limit shorter**, each a whole number of seconds from 1 to 3; anything else is refused with 2 and the reason, by `src/cli/devkit.ts` and `src/cli/run_app.ts` alike, both from `DEFAULT_TIME_LIMITS`. The start of a session is held to the scene's. The commands that proceed a session from the terminal (`npm run tomaton:start` and the others) take no such option and have no limit.

### Building, and a newer devkit

- **The devkit is cloned, not installed**: it has no programs (`bin`) and lists no files of a package (`files`), and every relative link of its Markdown leads to a file of the clone, one git keeps, which `src/test/markdown_links.test.ts` holds. Its commands are those of its `package.json`, run from the clone's folder: its own (`devkit`, `tomaton-apps:run`, `tomaton:start`, `tomaton:continue`, `tomaton:view`, `tomaton:record`) run its sources with Node, which runs a `.ts` file outside `node_modules`, and each prints its own `npm run` command in its usage line; the others run the programs of `@tomatonapp/tomaton-app`, installed in `node_modules` and run from their builds.
- **It names the other packages by their repositories** (`"@tomatonapp/tomaton-app": "github:tomatonapp/tomaton-app"`, and so on), so that `npm install` in a clone fetches and builds them all, and it carries the libraries an app imports ("Your apps and the examples").
- **It is built all the same**, to JavaScript and type declarations in `dist/`, which git ignores: `npm run build` runs TypeScript over `src/` without its tests and its pages (`tsc -p tsconfig.build.json`, which rewrites the `.ts` of each relative import to `.js`), and then `vite build`, which writes the pages to `dist/built_pages/`, served when the devkit runs from its build. `prepare` runs it, so `npm install` builds a clone. The entry `description` (`src/pages/room_page/description/description_tree.ts`) is built with the rest, since it runs in Node.
- **An app's test in a clone reaches the devkit's entries by the package's own name**: the app is inside the clone, whose `package.json` is named `@tomatonapp/devkit`, so Node and Vitest resolve `@tomatonapp/devkit/session-in-database` to the clone itself, through its `exports`, to what `dist/` holds (`vitest.apps.config.ts`). So after a change to the devkit's `src/`, `npm run build` again before the apps' tests. TypeScript, told the condition below by an app's `tsconfig.json`, reads the same entries from `src/`, and every other package from its build, which has no sources.
- **Each entry of `exports` names the built files, and the sources under the condition `tomatonapp-sources`**, which a linked copy (a workspace, or `npm link`) is resolved with, so it runs from its sources with no build between an edit and its effect ([`tomaton-app`'s `docs/architecture.md`](https://github.com/tomatonapp/tomaton-app/blob/main/docs/architecture.md) says how each tool is told). A tool that is not told it reads `dist/`, which is out of date or missing; `src/test/index.test.ts` checks that every package the devkit imports is read from its sources where it is linked, and from its build where it is installed.
- **A newer devkit is `git pull` and `npm install`**, which installs what the newer devkit names and builds it again. Your apps, the examples and the rooms are in folders git passes over, so a pull leaves them as they are.
- **The packages it stands on stay at the commits npm first installed**, which npm keeps in the clone's own `package-lock.json` (git passes over it, since a lock file kept in the repository would pin every clone to one commit): `npm install` keeps them, and `npm update` fetches the newest of each, with the newest of the libraries within what the devkit names.

### Tests

- In a clone, `npm install` installs the other packages from their repositories and builds the devkit, and `npm run lint`, `npm run typecheck` and `npm test` are its three checks, which `.github/workflows/check.yml` runs on every push.
- Its tests run the server on free ports, and its sessions, with the small apps of `@tomatonapp/tomaton-app/test`, Pick Up most of all, written into a folder where a test needs one (`src/test/test_app.ts`) and changed where it needs that (`src/test/changed_apps.ts`, `src/test/going_round.ts`). Every source file has a test file in a `test` folder beside it, and the conventions of [`tomaton`'s `CONVENTIONS.md`](https://github.com/tomatonapp/tomaton/blob/main/CONVENTIONS.md) hold here.
- `src/test/messages_agree.test.ts` checks that an app's generated frontend types and the session controller's messages say the same, and that the session service's `LiveSession` fits the session controller's.
- `src/test/start_devkit.test.ts` runs the whole devkit and opens rooms' sockets through Vite.
- The artifacts' and the command line's tests compare what was kept with a session proceeded straight through by the session service alone, in memory (`src/test/straight_through.ts`).
