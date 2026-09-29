# VideoVault

## Author: Frank Mogashoa

VideoVault is a Manifest V3 Chrome/Brave extension for saving and organizing videos. It is **backend-backed**: videos and collections live in PostgreSQL through the Media Collector Spring Boot API, not in the browser. The Angular preview on <http://localhost:8081/> loads this exact UI in an iframe, so both share one code path and one API client.

## Load in Chrome

1. Open `chrome://extensions` (or `brave://extensions`).
2. Enable **Developer mode** in the top-right corner.
3. Select **Load unpacked**, then choose this `video-vault` folder.
4. Pin VideoVault from the extensions menu and click its icon.

Start the backend first — see `collector/collector/README.md`. If it is not
running, the popup still opens and says so rather than failing silently.

## Save a video by link

1. Click **Save Current Video** in the popup. A "Save a video link" dialog opens.
2. Paste (or keep the auto-filled) media/video URL. The title field is optional.
3. Click **Save video**. The button shows `Saving…` and cannot be double-submitted.

What happens, in order:

```text
VideoVault JS validates the URL
  → js/api.js   POST http://localhost:8080/api/videos
  → Spring Boot controller → service → repository
  → PostgreSQL INSERT (videos)
  → 201 Created with the generated id
  → the library refreshes and the new card appears
```

The URL is saved as a record together with the metadata extracted for it. **The
video file itself is not downloaded** — this is "save the link", not "download
the media". Downloading is a separate, explicit action on the saved card.

Validation and failure behaviour:

| Situation | Result |
| --- | --- |
| Empty URL | Blocked in the dialog; no request is sent |
| Malformed URL | Blocked by the `type="url"` input; backend re-validates anyway |
| URL already saved | `409`; the popup offers to update the stored record |
| Backend unreachable | Clear connection error; the save is queued locally and replayed when the backend returns |
| Backend rejects input | `400`; the field-level message is shown under the input |

## Storage

The server is the source of truth. `chrome.storage.local` holds only:

- `videovault_pending_saves` — saves that could not reach the backend
- `videovault_remote_cache` — last successful response, for instant rendering
- `videovault_video_sidecars` — rich per-record fields the server does not model
  (duration, engagement, tags, creator), merged back over the server fields
- `videovault_api_base_url` — optional server-URL override

Clearing browser data or reinstalling the extension does not lose saved videos:
they are in PostgreSQL.

### Backend URL and CORS

The backend URL is configurable in one place — `js/config.js`:

- default: `http://localhost:8080` (`DEFAULT_API_BASE_URL`)
- runtime override: Settings -> Media Collector server, saved to extension
  storage under `videovault_api_base_url`
- build-time override: `globalThis.VIDEOVAULT_API_BASE_URL`

`js/api.js` is the only module that calls `fetch()` against the backend, so this
is the only place the URL has to be changed.

The backend must allow the extension origin. Its default already does:

```bash
CORS_ALLOWED_ORIGINS=http://localhost:8081,http://127.0.0.1:8081,chrome-extension://*
```

The `chrome-extension://*` scheme is pinned rather than a specific id because the
extension id is assigned by the browser at install time.

No manifest change is needed: `host_permissions` is already `<all_urls>` for
metadata extraction, which covers the API host. No permission was added for the
backend call.

### Endpoints used

| Call | Endpoint |
| --- | --- |
| List library | `GET /api/videos/search?size=200` |
| Read one | `GET /api/videos/{id}` |
| Save by link | `POST /api/videos` |
| Update | `PATCH /api/videos/{id}` |
| Toggle favourite | `PATCH /api/videos/{id}/favorite` |
| Delete | `DELETE /api/videos/{id}` |
| Collections | `GET`/`POST`/`DELETE /api/collections` |

### Console logging

`js/log.js` prefixes every line with `[VideoVault]`, so filtering the DevTools
console on `VideoVault` shows the whole save: button click, URL, the `POST`,
the status, the returned id, the library refresh and the new count. Failures
log the HTTP status and the reason. No token or credential is ever logged.

### Saving a link vs. downloading media

Saving records the URL and its metadata. It does **not** download the file.
Downloading is a separate, explicit action (see below) and is never triggered by
saving.

## Metadata extraction

Saving a link runs the pipeline in `js/metadata/`: platform detection, JSON-LD extraction, HTML/Open Graph/Twitter metadata, video-element inspection, and thumbnail candidate scoring. Metadata references and dimensions are stored instead of downloading image binaries into extension storage. Existing flat records are normalized when read.

Canonical URLs and platform IDs are checked before saving. Duplicates can be cancelled or used to update existing metadata. Missing fields remain empty or `null`, so inaccessible metadata does not prevent saving. CORS, content security policy, authentication, rate limits, and platform privacy settings may still limit extraction. The extension does not bypass login, DRM, paywalls, or protected delivery.

```text
js/metadata/
├── metadataExtractor.js
├── jsonLdExtractor.js
├── thumbnailExtractor.js
└── platformDetector.js
```

Load the unpacked extension, open a public video page, click **Save Current Video**, and review the extraction progress and result summary. The gallery displays the best discovered thumbnail, duration, and resolution when available.

## Live-tab metadata (content script)

Modern video platforms (YouTube, TikTok, Instagram, X, Twitch…) serve JavaScript app shells to plain HTTP requests, so the server-side `fetch` above often finds no meta tags, no JSON-LD, and no images. To fix that, the extension ships a content script (`js/metadata/tabExtractor.js`, registered under `content_scripts` in `manifest.json`) that reads the **live, fully-rendered DOM of the active tab** when you click **Save Current Video**: the real thumbnail, `<video>` poster/src/duration, and title. Live-tab results are merged with the server fetch (which still supplies canonical URLs and JSON-LD), with the live DOM winning for thumbnails, titles, and playback URLs.

After changing the extension, reload it at `chrome://extensions` so the updated code and the new content script are applied to already-open tabs.

### Why videos may not play inline

Platforms like Instagram, Facebook, X/Twitter, and Reddit send `X-Frame-Options`/CSP headers that forbid embedding, and no extension can bypass that. VideoVault now adds an **Open in new tab ↗** action to every player so those videos still play outside the popup, plus official embeds for TikTok and Dailymotion, and direct `<video>` playback of `.mp4/.webm/.mov/.m3u8…` when the page exposes a media `contentUrl`.

## SaveFrom fallback

When the native pipeline fails (JS-only page, login wall, missing thumbnail, no direct media URL), VideoVault falls back to SaveFrom (`js/downloads/downloadManager.js`):

- **At save time** — if extraction came up empty, the extension asks SaveFrom for the title, thumbnail, duration, and a direct download URL and merges them into the saved record.
- **At download time** — the Download button (on saved cards, browse cards, and the player) first uses any known direct URL; otherwise it tries SaveFrom's JSON endpoint and, if that is unavailable/Cloudflare-gated, opens **SaveFrom preloaded with the video** (`https://en.savefrom.net/?url=…`) in a new tab so you can still pick a format.
- **On save/login barriers** — the notice dialog gains a **Try SaveFrom ↗** link for the video URL.

Note: SaveFrom's historical public `helper.php?format=json` endpoint has been deprecated and may be Cloudflare-gated; the extension treats that as a normal miss and falls back to the SaveFrom app page, which always works from a real browser. The button inject snippet provided by SaveFrom (`sf-helper-agent.min.js`) is the one used on websites; the extension uses their app URL + best-effort API instead of injecting third-party scripts into pages.