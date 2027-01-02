/** The data the devkit's pages ask for, worked out from the app as it is now: what it says of an app that has a mistake. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { allAtOnce, jsonBytesOf, ownNumber, pickUp, wholeAppOf } from '@tomatonapp/tomaton-app/test';
import { Effect } from 'effect';
import { afterAll, describe, expect, it } from 'vitest';
import { writeLanes } from '../../test/async_apps.ts';
import { APP_ID, writePickUp, writeWholeApp } from '../../test/test_app.ts';
import { roomListDataResponseOf, roomPageDataResponseOf } from '../page_data.ts';
import { AsyncRoomSockets } from '../proxy/async_room_sockets.ts';
import { AsyncRooms } from '../proxy/async_rooms.ts';
import { OpenSessions } from '../proxy/open_sessions.ts';
import { openAsyncRoom, openRoom, roomsFolderOf } from '../proxy/proxy.ts';

const pickUpApp = writePickUp('page-data');
afterAll(pickUpApp.remove);
const { appDirectory } = pickUpApp;
const rooms = roomsFolderOf({ artifactDirectory: pickUpApp.artifactDirectory, appId: APP_ID });
const sessions = new OpenSessions();
const served = { appDirectory, rooms, sessions, asyncRooms: new AsyncRooms({ sessions, sockets: new AsyncRoomSockets() }), sandboxOrigin: 'http://localhost:5182' };

/** The JSON of a response, once it is worked out, with its status. */
const read = async (response: ReturnType<typeof roomListDataResponseOf>) => {
	const { status, body } = await Effect.runPromise(response);
	return { status, body: JSON.parse(String(body)) };
};

/** Writes `main` as the app's `schema/main.json`. */
const writeMain = (main: unknown): void => writeFileSync(join(appDirectory, 'schema', 'main.json'), jsonBytesOf(main));

describe('the data of the pages', () => {
	it("gives the room list the app's title, the fewest and the most actors its manifest says, and its agents", async () => {
		expect(await read(roomListDataResponseOf(served))).toMatchObject({
			status: 200,
			body: { appId: APP_ID, app: { title: 'Pick Up', minActors: 2, maxActors: 4, agents: [{ id: '0', name: 'Takes one' }, { id: '1', name: 'Fails' }] }, rooms: [] },
		});
	});

	it('reads the app again at each reload: of one with a mistake both pages are told the file, the path in it and what is wrong, and it is as before once mended', async () => {
		const { artifact } = await Effect.runPromise(openRoom({ rooms, appDirectory, newRoom: { actors: [{ type: 'person' }, { type: 'person' }], rootSeeds: undefined } }));
		const roomPage = () => read(roomPageDataResponseOf({ served, roomId: artifact.roomId }));
		const { main } = pickUp();
		main.extractors.isOver.expression = '1';
		writeMain(main);
		const mistake = expect.stringMatching(/schema\/main\.json[^]*extractors\.isOver/u);
		expect((await read(roomListDataResponseOf(served))).body.app).toEqual({ message: mistake });
		expect(await roomPage()).toEqual({ status: 500, body: { message: mistake } });
		writeMain(pickUp().main);
		expect(await roomPage()).toMatchObject({ status: 200, body: { title: 'Pick Up', names: ['Actor 1', 'Actor 2'], personIndices: [0, 1], isSessionOver: false, hasRevealedViews: false } });
	});

	it('tells the room page that a session is over, and that it has revealed views', async () => {
		const ownNumberApp = writeWholeApp({ name: 'page-data-own-number', files: wholeAppOf(ownNumber()) });
		const ownNumberRooms = roomsFolderOf({ artifactDirectory: ownNumberApp.artifactDirectory, appId: APP_ID });
		const servedOwnNumber = { ...served, appDirectory: ownNumberApp.appDirectory, rooms: ownNumberRooms };
		const newRoom = { actors: [{ type: 'agent', id: '0' }, { type: 'agent', id: '0' }] as const, rootSeeds: undefined };
		const { artifact } = await Effect.runPromise(openRoom({ rooms: ownNumberRooms, appDirectory: ownNumberApp.appDirectory, newRoom }));
		const { body } = await read(roomPageDataResponseOf({ served: servedOwnNumber, roomId: artifact.roomId }));
		ownNumberApp.remove();
		expect([body.isSessionOver, body.hasRevealedViews]).toEqual([true, true]);
	});

	it('gives the room list what may be chosen, and the room page what was', async () => {
		const chosenApp = writeWholeApp({ name: 'page-data-config', files: wholeAppOf(allAtOnce()) });
		const chosenRooms = roomsFolderOf({ artifactDirectory: chosenApp.artifactDirectory, appId: APP_ID });
		const servedChosen = { ...served, appDirectory: chosenApp.appDirectory, rooms: chosenRooms };
		const newRoom = { actors: [{ type: 'person' }, { type: 'agent', id: '0', config: { greatestNumber: 2 } }] as const, rootSeeds: undefined };
		const { artifact } = await Effect.runPromise(openRoom({ rooms: chosenRooms, appDirectory: chosenApp.appDirectory, newRoom }));
		const { body } = await read(roomPageDataResponseOf({ served: servedChosen, roomId: artifact.roomId }));
		const { app } = (await read(roomListDataResponseOf(servedChosen))).body;
		chosenApp.remove();
		expect([body.config, body.agentActorConfigs]).toEqual([{ sceneCount: 3, startingScore: 'zero', isAnyNumberAdded: false }, [{ actorIndex: 1, agentNumber: 0, config: { greatestNumber: 2 } }]]);
		expect([app.config.defaultConfig, app.agents[0].config.defaultConfig, app.configNames.directories.en.config.sceneCount]).toEqual([body.config, { greatestNumber: 5 }, { name: 'Scenes' }]);
	});

	it('says the type of the app and of the room, and of an async one its length and its countdown', async () => {
		expect((await read(roomListDataResponseOf(served))).body.app.type).toBe('sync');
		const lanesApp = writeLanes({ name: 'page-data-async' });
		const lanesRooms = roomsFolderOf({ artifactDirectory: lanesApp.artifactDirectory, appId: APP_ID });
		const servedLanes = { ...served, appDirectory: lanesApp.appDirectory, rooms: lanesRooms };
		const newRoom = { actors: [{ type: 'agent', id: '0' }, { type: 'person' }] as const, rootSeeds: undefined };
		const { artifact } = await Effect.runPromise(openAsyncRoom({ rooms: lanesRooms, appDirectory: lanesApp.appDirectory, newRoom, clock: { sessionSeconds: 12 } }));
		const list = await read(roomListDataResponseOf(servedLanes));
		const page = await read(roomPageDataResponseOf({ served: servedLanes, roomId: artifact.roomId }));
		await Effect.runPromise(servedLanes.asyncRooms.close());
		lanesApp.remove();
		expect(list.body).toMatchObject({ app: { title: 'Lanes', type: 'async', sessionSeconds: { min: 10, max: 20 } }, rooms: [{ roomId: artifact.roomId }] });
		expect(page).toMatchObject({ status: 200, body: { type: 'async', title: 'Lanes', names: ['Steps', 'Actor 2'], personIndices: [1], firstShown: 1, sessionSeconds: 12, countdownSeconds: 5 } });
	});
});
