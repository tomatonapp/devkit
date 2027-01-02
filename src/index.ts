/**
 * The devkit: what someone who writes an app is given to run it on their
 * own computer. It is given the path of an app, the app's id and
 * the artifact directory, keeps the app's rooms as artifacts in
 * `<artifact directory>/<app id>`, and serves what the site will serve: a
 * checked app, the app's frontend in a sandboxed frame from a second
 * port, and the session controller, connected to a proxy over those rooms.
 *
 * It knows nothing of how an app's frontend is built, which its command
 * that runs an app asks of `@tomatonapp/tomaton-app`. It is the one that
 * validates the app it runs, which was never uploaded: `@tomatonapp/session-service`,
 * which keeps its sessions, trusts what it is given. Nothing here imports
 * `@tomatonapp/tomaton`: what the devkit needs of a session it takes from the
 * session service, and of an app from `@tomatonapp/tomaton-app`.
 *
 * Reading order. The source is in four parts, and what each may import is
 * checked by `test/index.test.ts`: `shared/`, what the server writes and the
 * pages read (nothing of Node's, nothing of the browser's); `server/`, Node's
 * code with Effect; `pages/`, the browser's code, which is Vite's root; and
 * the top, which starts both, with the command line, the artifacts, and
 * `session_in_database.ts` and its async twin, which the three share.
 *
 *   session_in_database.ts                 a session opened in a database and proceeded as far as its agents take it, each call held to the time limits it is given (`@tomatonapp/devkit/session-in-database`)
 *   async_session_in_database.ts           an async session's: opened with its agents, one tick at a time or to its end with no clock (`@tomatonapp/devkit/async-session-in-database`)
 *   artifacts/room_id.ts                   the room id that names a room and its artifact
 *   artifacts/session_files.ts             what of an app a session is opened with, read from its folder and validated
 *   artifacts/artifacts.ts                 a room kept as a directory: who takes part, and its session in a database (an artifact)
 *   artifacts/async_artifacts.ts           what is an async room's alone of that: its length, its countdown and its frozen agents
 *   shared/api_addresses.ts                every address under /api/, spelled once
 *   shared/api_shapes.ts                   what goes over them
 *   shared/config.ts                       what may be chosen for a session, of the app and of each agent, and what its fields are called
 *   shared/countdown.ts                    how long an async room may be counted down to
 *   shared/standing.ts                     where a session stands, in words
 *   shared/room_list_data.ts               what the room list is given
 *   shared/room_page_data.ts               what the room page is given
 *   server/person_icon.ts                  the icon of a person
 *   server/response.ts                     a response of the devkit's as data, and what Effect's server writes for it
 *   server/served_app.ts                   the app, read and checked again for every page
 *   server/proxy/open_sessions.ts          the session of each room opened, kept open while the devkit runs, and the line each room's calls stand in
 *   server/proxy/proxy.ts                  what a page sends, read with schemas; opening a room, reading a view and sending an action
 *   server/proxy/room_sockets.ts           the open sockets of each room, with the actor each is for
 *   server/proxy/socket_upgrade.ts         a request for a socket upgraded to one or refused, whichever type its room is of
 *   server/proxy/async_room_sockets.ts     the open sockets of each async room, which carry the actions too
 *   server/proxy/tick_clock.ts             the clock of an async room: its countdown, then a tick at a time
 *   server/proxy/tick_log.ts               what the ticks of a room and its agents took, and what is printed of it
 *   server/proxy/async_rooms.ts            the async rooms held open: their clocks, their agents, and the actions taken in them
 *   server/proxy/api.ts                    the proxy's addresses, as the responses they give
 *   server/rooms_shown.ts                  what the pages show of a room
 *   server/page_data.ts                    the pages' data, as JSON
 *   server/sandbox/sandbox.ts              the second port: the frame's page of the app's frontend
 *   server/server.ts                       the /api/ addresses and the sandbox, with the routes of each
 *   pages/index.html                       the page every page of the devkit is
 *   pages/page.css                         the look every page shares
 *   pages/page_data_request.ts             the requests the pages ask for a page's data with
 *   pages/page_loading.tsx                 what every route shares
 *   pages/config_words.ts                  a field of a config and its value, in words
 *   pages/room_list/new_room_request.ts    the request the form opens a room with
 *   pages/room_list/clock_fields.tsx       the fields of the form an async app alone has: the length and the countdown
 *   pages/room_list/config_fields.tsx      the form of a config, the app's or one agent actor's
 *   pages/room_list/room_list_view.tsx     the room list, and the form that opens a room
 *   pages/room_page/shown_actor.ts         whose views a room page shows
 *   pages/room_page/action_request.ts      the request a person's action is sent with
 *   pages/room_page/config_drawer.tsx      what was chosen for the session, in a drawer
 *   pages/room_page/room_page_view.tsx     the room page: the devkit's bar, and the session controller
 *   pages/room_page/seconds_left.ts        how much of an async session is left, on the page's own clock
 *   pages/room_page/async_room_page_view.tsx   the room page of an async room: the same bar, the frame and the countdown over it
 *   pages/routes/__root.tsx                the root route: the page for an address no route names
 *   pages/routes/index.tsx                 /: the room list
 *   pages/routes/$appId/room/$roomId.tsx   /<app id>/room/<room id>?actor=<n>: a room
 *   pages/routeTree.gen.ts                 the route tree, written from routes/ by TanStack's generator; not edited
 *   pages/router.tsx                       the router, made on the route tree
 *   pages/main.tsx                         the start of the pages, which the page loads
 *   ../vite.config.ts                      the Vite config of the pages, which serves them from their sources and builds them into dist/built_pages/
 *   pages_server.ts                        the first port: Vite over the pages, from their sources or built, which passes /api/ on
 *   start_devkit.ts                        the server, then Vite in front, with its ports and time limits when none are given
 *   cli/devkit.ts                          `npm run devkit`: the command that starts it
 *   cli/run_app.ts                         `npm run tomaton-apps:run`: an app built into its dist/, the devkit started for it, and the app built again after each change
 *   cli/session_cli.ts                     the commands that proceed a session kept as an artifact, one action at a time
 *   cli/async_session_commands.ts          what those commands do for an async app: a whole session among agents, and printing one
 *   cli/session_words.ts                   what the commands of both types say, and how they refuse
 *   cli/session_start.ts                   `npm run tomaton:start`, and `tomaton:continue`, `tomaton:view` and `tomaton:record` beside it: each command a program
 */
export { DEFAULT_ARTIFACT_DIRECTORY } from './artifacts/artifacts.ts';
export {
	type AgentAnswer,
	type AgentFailure,
	type AsyncSessionEnded,
	type AsyncSessionInDatabase,
	type AsyncSessionOpenedInDatabase,
	type AsyncSessionShown,
	type AsyncTimeLimits,
	openAsyncSessionInDatabase,
	performTickWithAgents,
	proceedAsyncSession,
	readAsyncSessionShownTo,
	type TickWithAgents,
} from './async_session_in_database.ts';
export type { TimeLimits } from './session_in_database.ts';
export { DEFAULT_PORT, DEFAULT_SANDBOX_PORT, DEFAULT_TIME_LIMITS, type DevkitOptions, devkitStartedInWords, type RunningDevkit, startDevkit } from './start_devkit.ts';
