# CollectorFrontend

Angular 21 application that hosts the VideoVault browser extension UI.

> **No API integration.** This app does not call the Spring Boot backend. Video
> Vault persists to `chrome.storage.local` (falling back to `localStorage`
> outside Chrome). See `src/components/video-vault/README.md`.

## What this app actually is

The Angular side is a thin standalone shell: `App` renders a `RouterOutlet`, and
`app.routes.ts` redirects every path to a single `VideoVaultPage`. All the real UI
logic is framework-free ES modules under `src/components/video-vault/js/`
(modal, gallery, storage, metadata extraction, downloads, personalization),
tested directly with Vitest.

There is no `core/`, `features/` or `shared/` tree and no NgModules. The app
uses Angular 21's standalone-component model, where a component's `imports:`
replaces module wiring.

## Development server

```bash
npm install
ng serve
```

Then open `http://localhost:8081/`. The app reloads on file changes.

## Building

```bash
ng build
```

Artifacts go to `dist/`. Production output is budgeted at 500 kB initial and
1 MB maximum; the current build is roughly 188 kB raw / 51 kB transfer.

## Testing

Unit tests run on [Vitest](https://vitest.dev/):

```bash
ng test          # or: npx vitest run
```

Tests live in `tests/*.test.mjs` and import the extension modules directly, so no
DOM is required. `vitest.config.mjs` includes only `tests/**/*.test.mjs`, which
means `src/app/app.spec.ts` is not executed by this project.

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