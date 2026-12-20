/** The sandbox's addresses besides the frame's page, spelled once: the server lists each as a route, and the room page's data is made with them. */

/** What the address of a picture of the app starts with, on the sandbox's port: a picture is at its own path in the app, `/metadata/images/lake.png`. */
export const PICTURES_PATH = '/metadata/images/';

/** A picture of the app (GET), with its file's name where the route has `:file`. */
export const PICTURE_ROUTE = `${PICTURES_PATH}:file`;

/** The address the app's pictures are under, ending in `/`, on the sandbox at `sandboxOrigin`. */
export const picturesAddressOf = (sandboxOrigin: string): string => `${sandboxOrigin}${PICTURES_PATH}`;
