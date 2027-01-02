# `devkit/src/artifacts/`: artifacts, and the command line of a session

An **artifact** is what the devkit keeps of one room, from its pages or its command line. The command line (`devkit/src/cli/session_cli.ts`) proceeds a sync app's session one action at a time, kept as an artifact between actions, so that a person can take part among agents, and an async app's to its end at once (`devkit/src/cli/async_session_commands.ts`); its commands are in [`devkit/README.md`](../../README.md), "The command line", which is also the package as a whole.

## An artifact

```
<artifact directory>/<app id>/<room id>/
  artifact.json    who takes part, what was chosen, and the app's folder, which it was read from
  room.sqlite      the session and its agent actors, in the session service's tables for a session of its type
```

- The artifact directory is `artifacts/` of the folder the command runs in, which `npm run` makes the folder of its `package.json`, unless `--artifacts` names another.
- A **room id** is a UUID version 7 (`room_id.ts`, `roomIdOf`), so room ids sort as text in the order the rooms were opened.
- `artifact.json` holds `config`, what was chosen for the session, and each actor, in actor order: `{ type: 'person' }` or `{ type: 'agent', id, config }`, whose id is the agent's number in the app and whose config is that actor's own. Each config is there whole, also where none was given and it is the defaults, and is `{}` where there is nothing to choose. The file has no name, no seed and nothing of where the session stands.
- An async room's also says `type: 'async'`, `sessionSeconds`, `countdownSeconds` (0 for a room of the command line, which has none) and `frozenAgents`: the index of each actor whose agent failed, with the path in the agent's JSON and why. One that says no type is a sync room's.
- **A sync room's `artifact.json` is written once.** An async room's is written again when an agent is frozen, and at no other time, since the database does not say which are.

## Where things are

What of an app a session is started with is read in `session_files.ts` (`readSessionFiles`), and everything done with an artifact is in `artifacts.ts`, which the command line and the proxy both use: `startArtifact`, `requireArtifact`, `requireArtifactInApp`, `openArtifactSession`, `sendArtifactAction`, `readArtifactStart`, `listArtifacts`, and the words of every failure (`messageOfFailure`, `messageOfSessionFailure`). What is an async room's alone is in `async_artifacts.ts`: `startAsyncArtifact`, `openAsyncArtifactSession` and `keepFrozenAgents`.

## What holds here

- **An app is validated each time a session of it is started**, since the session service validates nothing: its `manifest.json` and its `schema/`, and no other file, so an app without words or a frontend is run too. A mistake is told with the file and the path in it. The number of actors is held to the manifest's, and an agent is given by its number.
- **A config is validated there too** (`validateConfig` of `@tomatonapp/tomaton-app`), the app's and each agent actor's, against the files the session is started from. Where none is given, it is that of `default-config.json`. One that does not fit is refused in words (`ConfigRefused`), with each field and why, and is no failure of a session.
- **Nothing is written before the app is taken**: one with a mistake, too few or too many actors, an agent it does not have, or a config that does not fit leaves no folder. Nor does one whose start fails, in the app's `init.json` or an agent's.
- **A room keeps the app it was started with**, in its database, and is resumed from that: a later change of the app's files does not reach it.
- **Each call of a sync session is one transaction of the room's database**, so a process that stops leaves the session as it was before the call or after it. An action refused writes nothing.
- **An async session is saved at the end of each of its seconds**, so a process that stops leaves it as it was at the last one, and a room opened again goes on from there. How long it lasts is held to the manifest's `sessionSeconds` when it is started.
- **A room the devkit's server opens is held to its time limits, and the command line has none** ([`devkit/README.md`](../../README.md), "A session in a database"): `startArtifact` and `openArtifactSession` take `timeLimits`, which the command line never gives, so a run there goes on until it ends or reaches the session service's limit of 10,000 states. Held to them, a call that runs the tomaton or an agent is rolled back once its time has passed. A start past its time keeps nothing, not even the room's directory. `startArtifact` takes a room id drawn beforehand (`drawRoomId`), so that the server opens the room in the room's line.
- **The devkit keeps no name.** A person is `Actor <its actor number>` (`personNameOf`); an agent is its name in the app's display strings, or its id on the command line.
- **A room id is checked to be one written in full (`isRoomId`) before it is joined to any path**, so it can never name a path outside the artifact directory. There is no shortening of an id.
- **A room's directory is made without `recursive`**, so a room id that is there already is refused and never written over.
- **The functions of `artifacts.ts` return Effects** and take directories as given. Nothing in it reads `INIT_CWD`, prints or ends the process: that is the command line's.
- **An app's id is the name of its folder** (`requireAppId`), unless whoever starts the session gives another: the devkit serves an app from its `dist/`, under the id it was started with.
- **The seeds stay in the database while the session goes on.** The first line printed says `root seeds given` or `root seeds drawn at random`, never the seeds. The `secret` line is added by the call that ends the session.
- **A room whose files no longer fit is not read**: it is refused as unreadable and may be deleted.
- `listArtifacts` gives none for an artifact that cannot be read, so one artifact cannot keep the others from being listed.

## Tests

`test/artifacts.test.ts` runs Pick Up, a small app of `@tomatonapp/tomaton-app/test`, in artifact directories of its own, `test/session_files.test.ts` reads it from its folder with files changed or missing, and `devkit/src/cli/test/session_cli.test.ts` runs the command line as a program, since it ends the process. Both compare what was kept with a session proceeded straight through by the session service alone, in memory (`src/test/straight_through.ts`). `test/async_artifacts.test.ts` and `devkit/src/cli/test/async_session_commands.test.ts` do the same with Lanes, an async app (`src/test/async_apps.ts`).
