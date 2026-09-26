// Console logging for the VideoVault front end.
//
// Every line is prefixed with `[VideoVault]` so the whole request path is
// greppable in one DevTools console - filter on "VideoVault" to see a save
// travel from the button to the backend and back:
//
//   [VideoVault] Save button clicked
//   [VideoVault] Sending POST /api/videos
//   [VideoVault] Backend response: 201
//   [VideoVault] Video saved successfully
//   [VideoVault] Refreshing video list
//   [VideoVault] Videos loaded: 3
//
// This is developer instrumentation for the same reason the backend logs its
// request trace: to make an invisible network hop visible. It adds no
// behaviour and nothing else in the app reads it.
//
// Never pass a credential through here. The API is currently credential-free
// and sends no cookies or Authorization header, so there is nothing to leak -
// keep it that way if authentication is ever added.

const PREFIX = '[VideoVault]';

export function vvLog(...args) {
    console.log(PREFIX, ...args);
}

export function vvWarn(...args) {
    console.warn(PREFIX, ...args);
}

export function vvError(...args) {
    console.error(PREFIX, ...args);
}

export { PREFIX };
