# `devkit/src/artifacts/`: artifacts, and the command line of a session

An **artifact** is what the devkit keeps of one room, from its pages or its command line. The command line (`devkit/src/cli/session_cli.ts`) proceeds a session one action at a time, kept as an artifact between actions, so that a person can take part among agents; its commands are in [`devkit/README.md`](../../README.md), "The command line", which is also the package as a whole.

## An artifact

```
<artifact directory>/<app id>/<room id>/
  artifact.json    who takes part, and the JSON directory the tomaton was read from; written once
  room.sqlite      the session and its agent actors, in the session service's five tables
```

- The artifact directory is `artifacts/` of the folder the command runs in, which `npm run` makes the folder of its `package.json`, unless `--artifacts` names another.
- A **room id** is a UUID version 7 (`room_id.ts`, `roomIdOf`), so room ids sort as text in the order the rooms were opened.
- `artifact.json` holds each actor as given, in actor order: `{ type: 'person' }` or `{ type: 'agent', id }`. It has no name, no seed and nothing of where the session stands.

## Where things are

Everything done with an artifact is in `artifacts.ts`, which the command line and the proxy both use: `startArtifact`, `requireArtifact`, `requireArtifactInApp`, `openArtifactSession`, `sendArtifactAction`, `readArtifactStart`, `listArtifacts`, and the words of every failure (`messageOfFailure`, `messageOfSessionFailure`).

## What holds here

- **Each call is one transaction of the room's database**, so a process that stops leaves the session as it was before the call or after it. An action refused writes nothing.
- **A room the devkit's server opens is held to its time limits, and the command line has none** ([`devkit/README.md`](../../README.md), "A session in a database"): `startArtifact` and `openArtifactSession` take `timeLimits`, which the command line never gives, so a run there goes on until it ends or reaches `MAX_TRANSITIONS_TAKEN`. Held to them, a call that runs the tomaton or an agent is rolled back once its time has passed. A start past its time keeps nothing, not even the room's directory. `startArtifact` takes a room id drawn beforehand (`drawRoomId`), so that the server opens the room in the room's line.
- **The devkit keeps no name.** A person is `Actor <its actor number>` (`personNameOf`); an agent is its name in the app's display strings, or its id on the command line.
- **A room id is checked to be one written in full (`isRoomId`) before it is joined to any path**, so it can never name a path outside the artifact directory. There is no shortening of an id.
- **A room's directory is made without `recursive`**, so a room id that is there already is refused and never written over.
- **The functions of `artifacts.ts` return Effects** and take directories as given. Nothing in it reads `INIT_CWD`, prints or ends the process: that is the command line's.
- **`requireAppId` is the one thing the devkit knows of how an app's folder is laid out**: a JSON directory named `schema` gives the name of the folder it is in, and any other its own name.
- **The seeds stay in the database while the session goes on.** The first line printed says `root seeds given` or `root seeds drawn at random`, never the seeds. The `secret` line is added by the call that ends the session.
- **A room whose files no longer fit is not read**: it is refused as unreadable and may be deleted.
- `listArtifacts` gives none for an artifact that cannot be read, so one artifact cannot keep the others from being listed.

## Tests

`test/artifacts.test.ts` runs Pick Up, the small tomaton of `tomaton-v1/`'s tests (`@tomatonapp/tomaton-v1/test`), in artifact directories of its own, and `devkit/src/cli/test/session_cli.test.ts` runs the command line as a program, since it ends the process. Both compare what was kept with a session proceeded straight through in memory.
