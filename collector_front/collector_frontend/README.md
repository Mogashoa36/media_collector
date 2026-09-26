# CollectorFrontend

Angular 21 application that hosts the VideoVault browser extension UI.

> This app **is** wired to the Spring Boot backend. VideoVault persists to
> PostgreSQL through the Media Collector API — see
> [`collector/collector/README.md`](../../collector/collector/README.md).

## Ports

| Service | Port |
| --- | --- |
| PostgreSQL | `5432` |
| Spring Boot backend | `8080` |
| Angular preview (this app) | `8081` |

## What this app actually is

The Angular side is a thin standalone shell: `App` renders a `RouterOutlet`, and
`app.routes.ts` redirects every path to a single `VideoVaultPage`. That page is
one `<iframe src="/video-vault/popup.html">` — the **same** VideoVault UI the
browser extension loads, served from this origin. All the real UI logic is
framework-free ES modules under `src/components/video-vault/js/` (modal, gallery,
storage, API client, metadata extraction, downloads, personalization).

There is no `core/`, `features/` or `shared/` tree and no NgModules. The app
uses Angular 21's standalone-component model, where a component's `imports:`
replaces module wiring.

Because the preview and the extension share the same `js/` directory, there is
exactly **one** API client (`js/api.js` → `js/remote.js` → `js/storage.js`).
There is no Angular-only copy of the save-video logic.

## Development server

```bash
npm install     # only if node_modules is missing
npm start
```

Then open **<http://localhost:8081/>**. The app reloads on file changes. The
port is fixed to `8081` in `angular.json`, and the backend allow-lists this
origin in `CORS_ALLOWED_ORIGINS`.

## Building

```bash
npm run build
```

Artifacts go to `dist/`. Production output is budgeted at 500 kB initial and
1 MB maximum; the current build is roughly 188 kB raw / 51 kB transfer.

## Testing

Unit tests run on [Vitest](https://vitest.dev/):

```bash
npm test        # ng test
```

Tests live in `tests/*.test.mjs` and import the extension modules directly, so no
DOM is required. `vitest.config.mjs` includes only `tests/**/*.test.mjs`, which
means `src/app/app.spec.ts` is not executed by this project.

> **Known issue — pre-existing, unrelated to the backend integration.** On a
> clean install of `vitest@4.1.11` the runner fails to start: `npx vitest run`
> reports *"Vitest failed to find the runner"* for all six test files, and
> `ng test` reports *"[vitest-pool-runner]: Timeout waiting for worker to
> respond"*. Both reproduce on an unmodified checkout of the current commit, so
> this is a dependency/environment problem rather than a regression.
> `npm run build` is unaffected and succeeds.

## Console logging

`js/log.js` exposes `vvLog` / `vvWarn` / `vvError`, which prefix every line with
`[VideoVault]`. Filtering the DevTools console on `VideoVault` shows a complete
save:

```
[VideoVault] Backend: http://localhost:8080
[VideoVault] Save button clicked
[VideoVault] URL entered: https://www.youtube.com/watch?v=E2F5b2VhUpA
[VideoVault] Sending POST /api/videos
[VideoVault] Backend response: 201
[VideoVault] Created video - ID: 6a65f6df-bab5-4462-b72b-d662990e85de
[VideoVault] Video saved successfully
[VideoVault] Refreshing video list
[VideoVault] Videos loaded: 3
```

Failures log the HTTP status and the reason:

```
[VideoVault] Backend response: 400 (validation) Check the url field — must not be blank
[VideoVault] Save failed HTTP status: 409 conflict This video is already saved: …
[VideoVault] Backend unreachable (POST /api/videos) Failed to fetch
[VideoVault] Backend unreachable - rendering 3 cached video(s) instead of the server library
```

Nothing sensitive is logged: the API client records only the method, the path and
the status — never headers, bodies or tokens.

## Loading the browser extension

The extension is loaded unpacked from `src/components/video-vault` itself, not
from `dist/`:

1. Open `chrome://extensions` (or `brave://extensions`).
2. Enable **Developer mode**.
3. **Load unpacked** and select
   `collector_front/collector_frontend/src/components/video-vault`.
4. Click the VideoVault toolbar icon.

`manifest.json` already declares everything the API call needs:
`host_permissions: ["<all_urls>"]` covers `http://localhost:8080`, so no extra
permission is required to reach the backend. The backend allow-lists
`chrome-extension://*` so the generated extension id is accepted.

## Troubleshooting

**Gallery is empty and the console says "Backend unreachable"** — Spring Boot is
not running on 8080. Start it from `collector/collector` with
`./mvnw spring-boot:run`. VideoVault falls back to its last-known snapshot and
says so in the console rather than rendering a silently stale list.

**Saves are rejected with a CORS error** — the backend's
`CORS_ALLOWED_ORIGINS` must include `http://localhost:8081`.

**"Port 8080 already in use"** — see the port-conflict section of the backend
README; the `PEMHTTPD-x64` service from EDB Postgres Enterprise Manager ships
bound to 8080.

**Vitest cannot find the runner** — see the known issue above.

## Code scaffolding

```bash
ng generate component component-name
ng generate --help
```

## End-to-end testing

Angular CLI ships no e2e runner by default. The extension's real user flows need
a browser: load `src/components/video-vault` as an unpacked extension and drive
it from a video page.

## Additional resources

- [Angular CLI overview and command reference](https://angular.dev/tools/cli)