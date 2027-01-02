# `@tomatonapp/devkit`: the devkit

Where a tomaton app is made. Cloned, it holds your apps and the examples, the libraries an app is written with, and the commands that check, build and serve one. It serves an app on your own computer the way the site runs it: rooms opened in the browser, a session taken part in among the app's agents through the app's own frontend, and a finished one played back. Its command line proceeds a session from the terminal. Once an app is ready, you share it at [tomaton.app](https://tomaton.app), where people take part in it.

```sh
git clone https://github.com/tomatonapp/devkit.git
```

Changes from outside are not taken. A security problem is reported as [`SECURITY.md`](SECURITY.md) says.

The first sections are for people who make apps: the shortest way to an app in the browser and on tomaton.app, what to hand an AI that writes one, how to start the devkit, the time and the size limits an app is held to, and the command line. "How the devkit works" is for people who change it. What an app holds is in [`tomaton-app`'s README](https://github.com/tomatonapp/tomaton-app/blob/main/README.md).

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
   npm run tomaton-apps:run -- next-door
   ```

   `clover-hour` in place of `next-door` runs the other example.

3. Make your own app in `tomaton-apps/<name>/`, a folder you make (`mkdir -p tomaton-apps/<name>`), since a new clone has no `tomaton-apps/`, laid out as [`tomaton-app`'s README](https://github.com/tomatonapp/tomaton-app/blob/main/README.md#the-files) says, its viewer in `fe/view/`. The folder's name is the app's id, and the name the commands find it by.
4. Type-check it, run its tests, build it into `tomaton-apps/<name>/dist/`, which is checked again before it is written, check what was built, and serve it:

   ```sh
   npm run tomaton-apps:typecheck -- <name>
   npm run tomaton-apps:test -- <name>
   npm run tomaton-apps:build -- <name>
   npm run tomaton-app:validate -- tomaton-apps/<name>/dist
   npm run tomaton-apps:run -- <name>
   ```

5. Share it: sign in at [tomaton.app](https://tomaton.app), since a guest cannot submit an app, open [tomaton.app/upload-app](https://tomaton.app/upload-app), and choose the folder `tomaton-apps/<name>/dist/`. Anyone can see the app at once, and anyone can download its tomaton. It cannot be changed afterwards, only deleted, so try it here first.

## Your apps and the examples

- **Your apps are kept in `tomaton-apps/`** of the clone, each in a folder of its own, and the examples in `example-apps/`, a clone of [`tomatonapp/example-apps`](https://github.com/tomatonapp/example-apps). Git passes over both, so the devkit's own files stay as they were, and `git pull` brings a newer devkit without touching an app.
- **An app is found by its name in both folders**, at any depth. A name that two apps have, in one folder or across the two, is refused as several, so a new app takes a name no example has.
- **The devkit carries the libraries an app's frontend and tests import**: React and React DOM, Motion, Three with its types, Phaser, and Vitest. A library an app needs beside these is installed in the clone (`npm install <library>`), which adds it to the devkit's `package.json`: a change of your own, kept when you pull a newer devkit.
- **An app's tests proceed whole sessions among its agents** with the devkit's own entries, `@tomatonapp/devkit/session-in-database` for a sync app, `@tomatonapp/devkit/async-session-in-database` for an async one, and `@tomatonapp/devkit/description`, imported by the package's name from inside the clone ("Building, and a newer devkit").
- `npm run tomaton-apps:test` and `npm run tomaton-apps:typecheck` reach the apps of both folders; the devkit's own checks (`npm run lint`, `npm run typecheck`, `npm test`) leave both folders alone, so a clone with apps in it passes them.

## Writing an app with an AI

An AI can write an app in a clone, given:

- this README;
- [`tomaton-app`'s README](https://github.com/tomatonapp/tomaton-app/blob/main/README.md): what each file of an app holds, with a whole app as an example, its checks, its agents and its frame; and [`tomaton`'s README](https://github.com/tomatonapp/tomaton/blob/main/README.md): the definition, its expressions and its limits. A clone holds both after `npm install`, as `node_modules/@tomatonapp/tomaton-app/README.md` and `node_modules/@tomatonapp/tomaton/README.md`;
- the format's spec, as JSON Schema files, in `node_modules/@tomatonapp/tomaton-app/spec/`: the three files of `schema/` that hold rules (`main.json`, `init.json` and an agent's `agent.json`), the manifest and the display strings;
- the examples, `example-apps/next-door/` and `example-apps/clover-hour/`: apps with their agents, their frontends and their tests, written as the guide says; in Next Door one actor is active at a time, and in Clover Hour every actor sends an action in every scene.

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

## Opening a room

The form of the first page opens a room, with a person or an agent for each actor.

**What your app lets people choose is asked for there too**: a form for the `Config` of the app's `init.json`, and one under each actor that is an agent, for the `Config` of that agent's. Two actors of one agent may be given different configs. Each form begins at the defaults (`default-config.json`), and says each field and each choice as your display strings do, in the locale you last chose on a room's page. An app or an agent with nothing to choose has no form. A config that does not fit opens no room, and the form says which field is wrong. Once the room is open, **Config**, beside the choice of locale on its page, shows what was chosen.

**An async app's session goes on by the clock**, a tick every 30 ms, whether or not anyone acts, so its form also asks for:

- how long the session lasts, in seconds: between the two numbers of the app's manifest (`sessionSeconds`), and the longer unless you change it;
- the countdown from the opening of the room to the first tick: 5 to 60 seconds, and 5 unless you change it.

A person takes part in an async session on the devkit's pages alone: open the room's page once for each person, in a tab each, before the countdown ends. Everything goes on without a page too. If you stop the devkit during a session, it goes on from the last whole second when you open the room again, with no countdown.

Once the session is over, its page plays it back at the session's own pace: Play, Pause, and a slider that goes to any second. Your frontend is not told that it is shown a recording, and what it sends then is dropped.

**In the devkit, the agents of an async app run in the server's own process.** An agent that takes 100 ms to choose its action holds up the ticks for 100 ms. The ticks that were due in that time are skipped, and the next is performed at the first multiple of 30 ms from the first tick that has not passed, so the session runs slower than the clock. On the site it does not hold them up.

The terminal says what is slow in an async app, so look at it after a session:

- the first time a tick takes more than 30 ms, how long it took;
- the first time an agent passes its limit;
- an agent that failed and is frozen, with the place in its JSON and why;
- when the session is over, how many ticks it took, the median and the longest tick, and the longest answer of each agent.

## Trying an app at a phone's size

Make the browser's window narrow, and the app is drawn as a phone of that width draws it.

**In Chrome's device toolbar, set the device pixel ratio to 1.** With any other ratio the toolbar tells a sandboxed frame that it is narrower than it is: half as wide at a ratio of 2, a third at 3. Your frontend then draws into a corner of its frame, whatever its code does, since every size it can read is the smaller one. To set the ratio:

1. Choose **Responsive** as the dimensions. A named phone's ratio cannot be changed.
2. Open the menu at the right end of the toolbar (⋮) and choose **Add device pixel ratio**.
3. Set the **DPR** box that appears to 1.

A narrow window with no toolbar needs none of this: its frame is told its full width.

## Time limits

### A sync app

| What | May take at most |
|---|---|
| The start of a session, each agent's `init.json` included | 3 seconds |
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

### An async app

| What | May take at most | When it is passed |
|---|---|---|
| The start of a session, each agent's `init.json` included | 3 seconds | no session is started |
| One tick | 500 ms | the session ends in failure, with "the tick took more than 500 ms" |
| An agent choosing its action | 1 second | the agent chooses nothing this time and is asked again, and the session goes on |

They are the site's too, and no option changes them. **They are what stops an app that never ends, not what to aim for**: a session keeps to the clock only while a tick, with the agents asked before it, takes less than 30 ms. An agent is asked again no sooner than 250 ms after the last time, by the session's own time.

An agent whose rules fail, or whose action does not fit the app's `Action`, is frozen: it is not asked again, its actor sends nothing more, and the session goes on.

## Size limits

A session is held to sizes too. How large a view or a context grows is known only while the rules run, so `npm run tomaton-app:validate` cannot find an app that passes one of these: run whole sessions here, among agents and with people.

The bytes are those of the value as JSON, in UTF-8: a letter from `a` to `z` takes 1 byte, an `é` 2 and a `取` 3.

### A sync app

| What | May take at most | When it is passed |
|---|---|---|
| One scene: the views it shows every viewer, with the actions | 1,900,000 bytes | the session ends in failure |
| The views that one action, or the start, shows one viewer | 20 views | the session ends in failure |
| One action | 10,000 bytes | a person's is refused, with the reason, and they may send another; an agent's ends the session in failure |
| The scenes of a session | 10,000 scenes | the session ends in failure |

### An async app

| What | May take at most | When it is passed |
|---|---|---|
| What one viewer is shown in one second | 150,000 bytes | the session ends in failure |
| One action | 10,000 bytes | a person's is dropped, and nobody is told; an agent's freezes the agent, and the session goes on |

**A second is that of each viewer by itself**: each actor, the audience and the revealed view. A view that changes at every tick may then take about 4,300 bytes. One view has no limit of its own, so a large one now and then is allowed, and a view that did not change is not counted again, but for the one each second begins with.

### An app of either type

| What | May take at most | When it is passed |
|---|---|---|
| The context of the session | 1,000,000 bytes | the session ends in failure |
| The context of an agent | 500,000 bytes | in a sync app the session ends in failure; in an async app the agent is frozen, and the session goes on |
| The states one input goes through | 10,000 states | as for the context that the input was to change |

**A start that passes a limit starts no session.** A session that ends in failure keeps what came before: the actions already applied in a sync app, the ticks already performed in an async one. The reason says the limit, and in most cases the place in the app's JSON. `npm run tomaton:record -- <room id>` prints it for either type, and the terminal of the devkit as an async session ends.

**They are the site's too**, and no option changes them. The devkit's pages and the command line both hold your app to them, so you meet them here, and not after you upload it.

## The command line

The command line proceeds a sync app's session one action at a time, kept as a room between actions, so that a person can take part among agents from the terminal. An async app's it runs to its end at once, among agents ("An async app" below).

| Command | Does |
|---|---|
| `npm run tomaton:start -- <app folder> <actor>... [--config <config as JSON>] [--seed <root seeds>]` | starts a session as a room and proceeds it; with an agent as every actor it proceeds the whole session |
| `npm run tomaton:continue -- <room id> <actor index> <action as JSON>` | submits a person's action for the scene the session is at, and proceeds the session once the scene is ready |
| `npm run tomaton:view -- <room id> <actor index \| audience \| revealed>` | prints one actor's `LiveSession` as JSON; `revealed`, everything, once the session is over and if the app has revealed views |
| `npm run tomaton:record -- <room id>` | prints the record so far as JSON Lines, with the `secret` line last once the session is over |

- Each takes `--artifacts <dir>`.
- `<app folder>` is an app's folder, whose name is the app's id. Only its `manifest.json` and its `schema/` are read, and checked each time, so an app can be run before it has words or a frontend. Each `<actor>` is `person`, or the number of an agent (`0` for `schema/agents/0/`), in actor order; a number may be given more than once. There are as many actors as the manifest says the app takes, or the session is refused.
- `--config` gives what is chosen for the session, as JSON, and an agent actor's own config is the word right after that agent's number, a JSON object. Each is given whole, and is the defaults when it is left out. One that does not fit is refused, with the field and why:

  ```sh
  npm run tomaton:start -- tomaton-apps/my-app person 0 '{"greatestNumber":2}' 0 --config '{"sceneCount":5}'
  ```

- `--seed` gives the root seeds every seed of the session is cut from: whole numbers from 0 to 2^32 - 1, separated by commas, four for each seed (the session's, the order's, then each actor's), so `4 × (2 + actors)` of them. The same agents, configs and root seeds give the same session again. Without it the root seeds are drawn at random.
- The first line printed says `root seeds given` or `root seeds drawn at random`, never the seeds, which stay in the room's database while the session goes on.
- A finished session is given again by the `secret` line of its record.
- Exit codes: 0 when the session is where it was asked to be; 1 when a file is not valid, something was refused or the session failed; 2 when the command was not understood.
- A session that fails as it is proceeded is kept all the same, with what was applied and the `failed` line. One that cannot be started keeps nothing.
- No command has a time limit: a scene or an agent that goes round without end is stopped once it has gone through 10,000 states.
- An app's sessions are kept as rooms and in no folder of the app.
- `tomaton:continue` tells no open page: it is not the devkit's server.

### An async app

| Command | Does |
|---|---|
| `npm run tomaton:start -- <app folder> <agent>... [--config <config as JSON>] [--session-seconds <n>] [--seed <root seeds>]` | runs a whole session among agents, as fast as it can be computed, with no countdown, kept as a room, and prints its result |
| `npm run tomaton:view -- <room id> <actor index \| audience \| revealed>` | prints the session's time, its length, the view that actor was last shown and, once it is over, the result, as JSON; `revealed`, everything, once the session is over |
| `npm run tomaton:record -- <room id>` | prints JSON Lines: the actor count and the session's length first, then each view of each viewer, then the result or why the session failed, and the seeds last, once it is over |

- Every actor is an agent. `person` is refused, and so is `npm run tomaton:continue`: a person takes part on the devkit's pages.
- `--session-seconds` is how long the session lasts, between the two numbers of the manifest, and the longer when it is left out. A sync app takes none.
- The same agents, configs, root seeds and length give the same session again. Agents that fail are frozen, as in a room, and printed.
- A viewer in the record is an actor's index, -1 for the audience or -2 for the revealed view, which is there once the session is over. A view is written only where it changed, and again at the start of each second.

## Where the rooms are kept

Each room, opened on the pages or by `npm run tomaton:start`, is kept as an **artifact**: a folder with its session in a SQLite file, at `<artifact directory>/<app id>/<room id>/`. The artifact directory is `artifacts/` of the folder the command runs in, which `npm run` makes the clone's, the folder of its `package.json`, unless `--artifacts` names another. Git passes over it. A room whose files no longer fit the devkit is refused as unreadable, and may be deleted. [`src/artifacts/README.md`](src/artifacts/README.md) has the rest.

## How the devkit works

`@tomatonapp/devkit` serves an app on this computer as the site serves one. It is given the path of an app (an app's `dist/`), the app's id and the artifact directory, and keeps the app's rooms there as artifacts. It keeps a session with `@tomatonapp/session-service` and proceeds it in `src/session_in_database.ts`, or, an async app's, in `src/async_session_in_database.ts`, checks an app with `@tomatonapp/tomaton-app`, and puts the session controller on its room page. **Which type a room is of follows from the `type` of its app's manifest**, read when the room is opened and kept in its artifact. It knows nothing of how a frontend is built: its command that runs an app (`src/cli/run_app.ts`) has `@tomatonapp/tomaton-app` build it.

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
| `src/async_session_in_database.ts` | an async session's, one tick with its agents at a time or a whole session at once, an entry of its own: `@tomatonapp/devkit/async-session-in-database` | |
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
- **An async room has a clock in the server** (`server/proxy/async_rooms.ts`), started when the room is opened, or first read since the devkit started, and stopped when its session is over or the devkit stops. Each tick, with the agents asked before it, is one of the room's calls and stands in its line.
- The app is read and checked again for every page (`server/served_app.ts`), so an app written afresh shows on the next reload.
- Until Vite listens the server responds with 503. A port that cannot be had fails the start, having stopped what had started. On stopping, the server tells every open socket that it goes away (1001) before it waits for its connections.

### A session in a database

`src/session_in_database.ts` holds a session and its agent actors together (`SessionInDatabase`: `{ database, service, agentActorServices, timeLimits }`).

- `openSessionInDatabase` is given the app, as the JSON of its `main.json`, `init.json` and `initial-context.json`, the app's config, and the agent of each actor, as the JSON of its `agent.json`, `init.json` and `initial-context.json`, with that actor's config, or none for a person. It validates nothing: the config is the caller's to validate, and there is no default. It opens the session with each agent actor in one transaction, which runs the app's `init.json` and then each agent's, and **keeps nothing when one of them fails**, an agent's included (`ActorFailed`); `resumeSessionInDatabase` resumes them. Each is given the time limits (`TimeLimits`: a scene's milliseconds, which the start is held to too, and an agent's question's), or none.
- `proceedSession` proceeds the session as far as its agents take it: each agent actor yet to submit chooses its action and submits it, in actor order; a ready scene is performed; it stops when the scene waits for people alone or the session is over. An agent whose rules fail, or whose action does not fit the app's `Action`, a limit of it included, ends the session in failure at once, keeping nothing of what it computed. Each call is one transaction.
- **Given time limits, each call that runs the tomaton or an agent is held to its time** (`inTransactionWithinTime`): it runs in a transaction that may pause, `BEGIN` to `COMMIT` on the session's database, pausing every 256 operations so that the time is heard, and once the time has passed it is stopped at a pause and rolled back, keeping nothing. One expression is never cut short. A start past its time keeps nothing (`StartTookTooLong`); a scene past its own ends the session in failure, of the tomaton ("the scene took more than 3 seconds"), and an agent's action past its own, of its actor ("the agent did not choose its action within 3 seconds"), each in a transaction of its own. The words say the time and name no state, and the room's page shows them in its bar.
- **The limits are the site's**: 3 seconds each for a start, a scene and an agent's question, so an author meets them here first. The site tries a slow scene or question up to 3 times more before it ends the session; the devkit tries nothing again, so that an author sees at once what is too slow.
- **Given none, it waits as long as an advance takes**, which the session service's limit of 10,000 states bounds, in `inTransaction`, with no pause added: the command line, and a session kept in memory. Neither the app nor the session service knows of a time.
- It runs in the devkit's own process, after a session is started and after each action that made a scene ready.
- The apps' tests, and a tool that proceeds a series of sessions, proceed whole sessions among agents with it, on a database in memory, with no time limit.

### An async session in a database

`src/async_session_in_database.ts` holds an async session and its agent actors together (`AsyncSessionInDatabase`), with when each agent was last asked and which are frozen.

- `openAsyncSessionInDatabase` is given the app, its config, the agent of each actor with that actor's config or none, the seeds and how long the session lasts, all validated by the caller; `resumeAsyncSessionInDatabase` resumes them as they were last saved, given which agents were frozen, which the database does not say.
- **`performTickWithAgents` is the one way a tick is performed**, by the server's clock and the command line alike: each agent that is due chooses an action from the view its actor is shown now, in actor order, and submits it; then the tick is performed, and its report given with what each agent answered and how long each took. At the end of a second of the session, and at its end, the agent actors are saved, as the session is.
- `proceedAsyncSession` performs tick after tick with no clock and gives how the session ended, the same for the same configs and seeds. The apps' tests and the command line use it.
- `readAsyncSessionShownTo` is the session as one viewer is shown it now.
- **An agent that fails once the session is open never ends it** (one whose `init.json` fails opens none, as in a sync session): its failure is given once, to be printed and kept, and it is not asked again. A tick that fails ends the session in failure.
- **Given time limits** (`AsyncTimeLimits`), a start, a tick and an agent's question are each stopped once their time has passed, as a sync scene is, keeping nothing of what was computed. The server's are `ASYNC_TIME_LIMITS` (`src/server/proxy/async_rooms.ts`). Given none, each takes as long as it takes.

### Its options

- `npm run devkit -- <app dir> <app id> [--artifacts <dir>] [--port <n>] [--sandbox-port <n>] [--agent-seconds <n>] [--scene-seconds <n>]` starts it. `npm run tomaton-apps:run -- <app name or folder>` builds an app and starts it, and takes the same options but the app and the app id.
- **The devkit always holds a room's session to the site's limits**: 3 seconds each for a scene, the start of a session and an agent's question (`DEFAULT_TIME_LIMITS` of `src/start_devkit.ts`, which is also the most an option may ask). **`--scene-seconds` and `--agent-seconds` only make a limit shorter**, each a whole number of seconds from 1 to 3; anything else is refused with 2 and the reason, by `src/cli/devkit.ts` and `src/cli/run_app.ts` alike, both from `DEFAULT_TIME_LIMITS`. The start of a session is held to the scene's. The commands that proceed a session from the terminal (`npm run tomaton:start` and the others) take no such option and have no limit. An async session is held to `ASYNC_TIME_LIMITS`, which no option changes.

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
- Its tests run the server on free ports, and its sessions, with the small apps of `@tomatonapp/tomaton-app/test`, Pick Up most of all, and All at Once where there is something to choose, written into a folder where a test needs one (`src/test/test_app.ts`) and changed where it needs that (`src/test/changed_apps.ts`, `src/test/going_round.ts`), and with Lanes, a small async app of its own (`src/test/async_apps.ts`). An async room's clock is tested on Effect's test clock. Every source file has a test file in a `test` folder beside it.
- `src/test/messages_agree.test.ts` checks that an app's generated frontend types and the session controller's messages say the same, of a sync app and of an async one, and that the session service's `LiveSession` fits the session controller's.
- `src/test/start_devkit.test.ts` runs the whole devkit and opens rooms' sockets through Vite.
- The artifacts' and the command line's tests compare what was kept with a session proceeded straight through by the session service alone, in memory (`src/test/straight_through.ts`).
