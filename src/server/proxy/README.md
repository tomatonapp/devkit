# `devkit/src/server/proxy/`: the proxy

The proxy opens a room, reads a view and sends an action over the artifacts of the rooms folder, and holds the rooms' sockets. The package as a whole is in [`devkit/README.md`](../../../README.md), and an artifact in [`devkit/src/artifacts/README.md`](../../artifacts/README.md).

## Its addresses

| Address | Does | Responses |
|---|---|---|
| `POST /api/rooms` | opens a room | 201 with its room id, and `message` when its session failed at once; 400 with `message` when the app has a mistake or does not take those actors |
| `GET /api/rooms/<room id>/view?actor=<n>` | a `LiveSession` with every view so far, for the tools that drive the room page in a browser; -2 for the revealed views | 400 for -2 while the session goes on, or when it has none |
| `POST /api/rooms/<room id>/actions` | sends `{ actorIndex, scene, action }` | 204 when taken; 400 with `message` when not; 404 for no such room; 409 when taken and the session then failed. An action that does not fit the app's `Action` is not taken, and `message` says where and why |
| `GET /api/rooms/<room id>/socket?actor=<n>` | a room's socket, for a person's index, -1, or -2 for the revealed views | 403 for another `Origin`; 404 for no such room; 400 for any other index, and for -2 while the session goes on or when it has none; 426 for a request that asks for no WebSocket |

## Where things are

| File | Holds |
|---|---|
| `api.ts` | each address's response, as an Effect that runs without a server, and `readRoomSocketRequest` |
| `proxy.ts` | the schemas a request is read with |
| `open_sessions.ts` | `OpenSessions`: the session of each room kept open while the devkit runs, so a room's app and agents are read once; the time limits its sessions are held to; and the line each room's calls stand in (`inLine`) |
| `room_sockets.ts` | `RoomSockets`: the sockets of each room, and telling them |

## What holds here

- **A socket is upgraded only for a request whose `Origin` is the first port's.**
- **A socket's request is read first, as data, before any socket opens** (`readRoomSocketRequest` gives a `SocketRequest`: whose socket it is, or the status and words it is refused with).
- **A room's calls stand in line** (`inLine`), each started once the one before it has ended: opening it, an action with the session proceeded after it and its sockets told, reading a socket's whole session with its joining the room's listeners, the view, and the room page's reading of where the scene stands. A call held to its time pauses so that its time is heard, with its transaction open on the room's one connection, and a pause lets another request in; in line, nothing else uses the room's database until that call has ended, no action falls between a socket's first message and its next, so **a socket has a scene either in the whole session it read when it joined or told to it after, never neither and never both**, and two actions sent at once are taken one after the other. A call runs to its end on a fiber of its own, even when its request goes away.
- **The response to an action waits for the session to be proceeded**, and says 409 when the session then failed, a scene or an agent past its time among the reasons.
- **After the room takes an action, each of its sockets is given its own actor's live session**: of each scene report of the session proceeded after it, in order, and then, while the session is not over, of the session as it stands, with no views. A session that is over is sent and the socket closed.
- **What a viewer is sent is theirs alone**: an actor's views, info and submitted action go to that actor's socket and no other, and the audience's socket gets the audience's views, with no info and no action.
- **What a socket sends is not read.**
- **An address that changes a room takes only a request that says it sends JSON**, and what a page sends is read for its shape first.
- **`tomaton:continue` from the command line tells no open page**: it is not the devkit's server.
- Stopping the devkit closes every open socket (1001).
- A person's icon is the devkit's own (`server/person_icon.ts`); an agent's is the app's `metadata/agent-icons/<n>.png`.

## Tests

`test/api.test.ts` gives the proxy's responses and reads a socket's request with no server, and stops a start, a scene and an agent's action that go round without end (`src/test/going_round.ts`). `test/room_sockets.test.ts` holds sockets on a server of its own. `test/open_sessions.test.ts` keeps a room's session open, and lines a room's calls up. `src/server/test/server.test.ts` opens a socket while a scene is performed, and has the scene once; and it reads every message each viewer of a session is sent, for what is another's.
