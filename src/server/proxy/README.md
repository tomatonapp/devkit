# `devkit/src/server/proxy/`: the proxy

The proxy opens a room, reads a view and sends an action over the artifacts of the rooms folder, and holds the rooms' sockets. The package as a whole is in [`devkit/README.md`](../../../README.md), and an artifact in [`devkit/src/artifacts/README.md`](../../artifacts/README.md).

## Its addresses

| Address | Does | Responses |
|---|---|---|
| `POST /api/rooms` | opens a room | 201 with its room id, and `message` when its session failed at once; 400 with `message` when the app has a mistake or does not take those actors or a config |
| `GET /api/rooms/<room id>/view?actor=<n>` | a `LiveSession` with every view so far, for the tools that drive the room page in a browser; -2 for the revealed views | 400 for -2 while the session goes on, or when a sync one has none |
| the same, of an async room | the session's time and length, that viewer's view now, and the result or the failure once it is over | the same |
| `GET /api/rooms/<room id>/seconds?actor=<n>&from=<second>` | what that viewer was shown in each second of an async session that is over, from second `from`, or 0 when left out: at most 10 seconds at once (`MOST_SECONDS_A_REQUEST`), and none past the end | 404 for no such room; 409 while the session goes on; 400 for a sync room, for an index the session has not, and for a `from` that is no whole number from 0 |
| `POST /api/rooms/<room id>/actions` | sends `{ actorIndex, scene, action }` | 204 when taken; 400 with `message` when not; 404 for no such room; 409 when taken and the session then failed. An action that does not fit the app's `Action` is not taken, and `message` says where and why. 409 for an async room, which takes its actions over its socket |
| `GET /api/rooms/<room id>/socket?actor=<n>` | a room's socket, for a person's index, an agent's once the session is over, -1, or -2 for the revealed views | 403 for another `Origin`; 404 for no such room; 400 for any other index, for an agent's while the session goes on, and for -2 while it goes on or when a sync one has none; 426 for a request that asks for no WebSocket |
| the same, of an async room | a socket for any actor's index, an agent's at any time, -1, or -2 for the revealed view, which carries the person's actions too | the same, but for an agent's index |

`POST /api/rooms` takes `{ actors, config?, rootSeeds? }`. An actor is `{ type: 'person' }` or `{ type: 'agent', id, config? }`. `config` is what is chosen for the session, and an agent's `config` what is chosen for that actor: an object with a value for each field, or the defaults when it is left out. One that does not fit is refused with 400, and `message` names each field and why.

For an async app it takes also:

| Field | Refused with 400 unless it is | Left out |
|---|---|---|
| `sessionSeconds` | a whole number between the two of the manifest | the manifest's `max` |
| `countdownSeconds` | a whole number from 5 to 60 | 5 |

Either is refused for a sync app.

## Where things are

| File | Holds |
|---|---|
| `api.ts` | each address's response, as an Effect that runs without a server, and `readRoomSocketRequest` |
| `proxy.ts` | the schemas a request is read with |
| `open_sessions.ts` | `OpenSessions`: the session of each room kept open while the devkit runs, so a room's app and agents are read once; the time limits its sessions are held to; and the line each room's calls stand in (`inLine`) |
| `room_sockets.ts` | `RoomSockets`: the sockets of each sync room, and telling them |
| `async_rooms.ts` | `AsyncRooms`: the async rooms held open, each with its session and its clock; a person's actions taken; and the time limits (`ASYNC_TIME_LIMITS`) |
| `tick_clock.ts` | when each tick is performed: the countdown, then each tick at a slot of the grid, and which slot is next |
| `tick_log.ts` | what the ticks and the agents' answers took, and what is printed of it |
| `async_room_sockets.ts` | `AsyncRoomSockets`: the sockets of each async room, telling them, and reading what they send |
| `socket_upgrade.ts` | a request upgraded to a socket or refused, for a room of either type |

## What holds here

- **A socket is upgraded only for a request whose `Origin` is the first port's.**
- **A socket's request is read first, as data, before any socket opens** (`readRoomSocketRequest` gives a `SocketRequest`: whose socket it is, or the status and words it is refused with).
- **A room's calls stand in line** (`inLine`), each started once the one before it has ended: opening it, an action with the session proceeded after it and its sockets told, reading a socket's whole session with its joining the room's listeners, the view, and the room page's reading of where the scene stands. A call held to its time pauses so that its time is heard, with its transaction open on the room's one connection, and a pause lets another request in; in line, nothing else uses the room's database until that call has ended, no action falls between a socket's first message and its next, so **a socket has a scene either in the whole session it read when it joined or told to it after, never neither and never both**, and two actions sent at once are taken one after the other. A call runs to its end on a fiber of its own, even when its request goes away.
- **The response to an action waits for the session to be proceeded**, and says 409 when the session then failed, a scene or an agent past its time among the reasons.
- **After the room takes an action, each of its sockets is given its own actor's live session**: of each scene report of the session proceeded after it, in order, and then, while the session is not over, of the session as it stands, with no views. A session that is over is sent and the socket closed.
- **What a viewer is sent is theirs alone**: an actor's views, info and submitted action go to that actor's socket and no other, and the audience's socket gets the audience's views, with no info and no action.
- **What a sync room's socket sends is not read.**
- **An address that changes a room takes only a request that says it sends JSON**, and what a page sends is read for its shape first.
- **`tomaton:continue` from the command line tells no open page**: it is not the devkit's server.
- Stopping the devkit closes every open socket (1001).
- A person's icon is the devkit's own (`server/person_icon.ts`); an agent's is the app's `metadata/agent-icons/<n>.png`.

## An async room

- **Its clock runs from the moment it is opened**: the countdown, during which nothing is performed, then a tick with its agents every 30 ms, in the room's line, until the session is over.
- **Every tick begins at a slot of a grid**: the time the first was due, slot 0, and every 30 ms after it. Once a tick's work is done, the next is at the closest slot that has not passed, and never at its own again, so a timer that rings late delays its own tick alone. A slot that passed while a tick was at work is skipped: after a tick of 70 ms at slot 0, the next is at slot 3, at 90 ms. Nothing is caught up and no two ticks are performed together, so the views come evenly, and a slow app's session takes 30 ms longer by the clock for each slot skipped, and the same by its own time.
- **The grid is kept in memory alone**, and begins anew when a room goes on after the devkit was stopped.
- **A room that was going on when the devkit stopped goes on when it is first asked for again**, its page or its socket, from the last second kept, at once.
- **A socket is sent** `asyncSession`, how the session stands for its viewer, when it opens, at the first tick, and when the session is over, after which it is closed; and `asyncView` after each tick that changed its viewer's view. The messages are the session controller's (`@tomatonapp/session-controller/async-room-messages`).
- **A socket's `action` is submitted for the next tick** when the socket is that of a person's actor. One of the audience or of an agent's actor, one sent during the countdown or after the end, one the session refuses, and anything that is no action is dropped, with no word to the page: the next view shows what holds.
- **The agents run in this process**, so one that thinks for long holds up the ticks of every room.
- What a tick dies with is printed and stops the room's clock.

## Tests

`test/api.test.ts` gives the proxy's responses and reads a socket's request with no server, of a sync room and an async one, and stops a start, a scene and an agent's action that go round without end (`src/test/going_round.ts`). `test/room_sockets.test.ts` holds sockets on a server of its own. `test/open_sessions.test.ts` keeps a room's session open, and lines a room's calls up. `src/server/test/server.test.ts` opens a socket while a scene is performed, and has the scene once; and it reads every message each viewer of a session is sent, for what is another's. It also has a whole async room, taken part in over its socket and gone on with once the devkit is started again. `test/async_rooms.test.ts` and `test/tick_clock.test.ts` run a room's clock on Effect's test clock, `test/async_room_sockets.test.ts` holds its sockets on a server of its own (`test/socket_server.ts`), and `test/tick_log.test.ts` reads what is printed.
