# Media Collector API

Spring Boot 4 REST API backed by PostgreSQL. Saves videos and files them into
named collections, with paginated search.

> **Not integrated with the frontend yet.** The Angular/browser-extension
> frontend currently persists to `chrome.storage.local` and never calls this
> API. See [Status](#status--what-is-and-is-not-wired) below.

## Requirements

- Java 17+
- PostgreSQL, installed natively on Windows (no Docker)
- Maven wrapper included (`mvnw`)

## Local setup

This project connects to a PostgreSQL server running directly on Windows. It
does not use Docker.

Start PostgreSQL so it is accepting connections on `localhost:5432`, then create
the database once (skip if it already exists):

```bash
psql -U postgres -c "CREATE DATABASE media_collector;"
```

The application defaults to: URL `jdbc:postgresql://localhost:5432/media_collector`,
user `postgres`, password `password`, API port `8080`. Override the database
settings with `DB_URL`, `DB_USERNAME` and `DB_PASSWORD` — see
[Configuration](#configuration).

Run the API:

```bash
./mvnw spring-boot:run
```

The wrapper may need its executable bit restored in a fresh checkout:

```bash
chmod +x mvnw
```

## Configuration

All settings have working defaults; override with environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `DB_URL` | `jdbc:postgresql://localhost:5432/media_collector` | JDBC URL |
| `DB_USERNAME` | `postgres` | Database user |
| `DB_PASSWORD` | `password` | Database password (local dev default) |
| `DB_POOL_SIZE` | `10` | Hikari max pool size |
| `DB_POOL_MIN_IDLE` | `2` | Hikari min idle |
| `DDL_AUTO` | `update` | Hibernate schema strategy |
| `PORT` | `8080` | HTTP port |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:8081` | Comma-separated allow-list, or `*` |
| `LOG_LEVEL` | `INFO` | Root and app log level |
| `HIBERNATE_SQL_LOG` | `OFF` | Set to a level to print SQL |
| `HIBERNATE_FORMAT_SQL` | `false` | Pretty-print SQL |
| `HIBERNATE_BATCH_SIZE` | `20` | JDBC batch size |

In production set `DDL_AUTO=validate` and manage schema with migrations.

## Architecture

```
Controller  →  Service  →  Repository  →  Entity  →  Database
```

`media.collector` is organised by feature, so everything about one aggregate
lives together:

```
media.collector
├── collection/    CollectionController → CollectionService → CollectionRepository → Collection
│   └── controller/ dto/ entity/ repository/ service/
├── video/         VideoController → VideoService → VideoRepository → Video
│   └── controller/ dto/ entity/ repository/ service/
├── config/        WebConfig (CORS), SecurityHeadersFilter
└── exception/     ApiExceptionHandler, ErrorResponse, ResourceNotFoundException
```

Supporting pieces:

- **DTOs** (`dto/`) keep the persistence model out of the HTTP contract.
  `VideoResponse` is byte-compatible with the JSON the controllers produced
  before DTOs existed, so clients are unaffected.
- **`ApiExceptionHandler`** turns every failure into one `ErrorResponse` shape
  (`timestamp`, `status`, `error`, `message`, `path`, `violations`). Stack
  traces, SQL and exception class names are logged server-side, never returned.
  Spring MVC's own status-carrying exceptions keep their original status.
- **`SecurityHeadersFilter`** adds `X-Content-Type-Options`, `Referrer-Policy`
  and `Cache-Control: no-store` to every response.

## Data model

```
collections             video_collections              videos
┌────────────┐          ┌─────────────────┐            ┌───────────┐
│ name (PK)  │          │ video_id (FK)   │            │ id (PK)   │
└────────────┘          │ collection_name │───────────▶│ title     │
                        └─────────────────┘            │ url       │
                                                        │ thumbnail │
   collection_name is a plain string, NOT a foreign key  │ platform  │
   to collections.name — see Collections below.          │ saved_at  │
                                                        │ favorite  │
                                                        └───────────┘
```

Indexes: `idx_videos_saved_at` (default "newest first" ordering),
`idx_videos_platform`, `idx_video_collections_video_id`.

`Video.collections` is `LAZY` and loaded via an `@EntityGraph`. It used to be
`EAGER`, which made the gallery issue one extra `SELECT` per row. A regression
test (`loadsCollectionsWithoutNPlusOne`) counts real SQL statements through a
Hibernate `StatementInspector` to keep it that way.

## Endpoints

### Videos

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/videos` | All videos, newest first |
| `GET` | `/api/videos/search` | Paginated + filtered — see below |
| `GET` | `/api/videos/{id}` | Single video, `404` if unknown |
| `POST` | `/api/videos` | `201` with the created video |
| `PATCH` | `/api/videos/{id}` | Partial update; omitted fields unchanged |
| `PATCH` | `/api/videos/{id}/favorite` | Toggles favourite |
| `DELETE` | `/api/videos/{id}` | `204` |

`GET /api/videos/search` accepts `query`, `platform`, `favorite`, `collection`,
`page` (0-based), `size` (default 20, max 200), `sort` (`savedAt` or `title`)
and `direction`. Wildcards typed in `query` (`%`, `_`) are matched literally.

It returns a stable envelope rather than Spring's `Page`:

```json
{
  "content": [ { "id": "...", "title": "..." } ],
  "page": 0, "size": 20,
  "totalElements": 1, "totalPages": 1,
  "first": true, "last": true
}
```

### Collections

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/collections` | All collections |
| `POST` | `/api/collections` | `201`; idempotent re-create |
| `DELETE` | `/api/collections/{name}` | Always `204`, present or not |

Example video payload:

```json
{
  "title": "Spring Boot Microservices Tutorial",
  "url": "https://example.com/video",
  "thumbnail": "https://example.com/image.jpg",
  "platform": "YouTube",
  "collections": ["Java", "Tutorials"]
}
```

Error body:

```json
{
  "timestamp": "2026-01-01T00:00:00Z",
  "status": 400,
  "error": "Bad Request",
  "message": "Validation failed",
  "path": "/api/videos",
  "violations": [{ "field": "title", "message": "must not be blank" }]
}
```

## Collections

Deleting a collection does **not** remove the name from videos that referenced
it: membership is stored as plain strings, not as a foreign key, so no
constraint fires. This is pinned by
`CollectionControllerWebTest#deletingCollectionLeavesStaleMembershipOnVideos`.
Cascade-cleanup is a product decision, not a refactor.

## Duplicate videos

`POST /api/videos` returns **409 Conflict** when a video with the same `url` is
already stored, and the response message names the existing record:

```json
{ "status": 409, "error": "Conflict", "message": "This video is already saved: LoFi" }
```

The check compares the trimmed URL, which is the same canonical page URL the
extension used to compare locally. It runs in `VideoService.create()` rather
than in the browser so it also covers other clients — a client-side check cannot
be trusted when a profile is offline or stale. To resolve a duplicate, call
`PATCH /api/videos/{id}`; a duplicate never overwrites the stored record.

## CORS

`CORS_ALLOWED_ORIGINS` is a comma-separated allow-list, default
`http://localhost:8081`. Set it to `*` only on a trusted network — that allows
any origin to read the library.

The allow-list is applied with `allowedOriginPatterns` rather than
`allowedOrigins` because a browser extension sends
`Origin: chrome-extension://<extension-id>`, and that id is assigned by the
browser store at install time. Listing exact origins would mean a config change
on every reinstall or store update, so the scheme is pinned in config instead:

```bash
CORS_ALLOWED_ORIGINS=http://localhost:8081,chrome-extension://*
```

There is no `Access-Control-Allow-Credentials`, and the API sets
`Cache-Control: no-store`, so no credentialed cross-origin request is possible.

## Security

There is **no authentication**. No `spring-security` dependency, no `User`
entity and no login endpoint exist; every endpoint above is open to anyone who
can reach the port. `CORS_ALLOWED_ORIGINS` restricts browser origins but is not
access control. Treat the API as trusted-network-only, or add Spring Security
before exposing it.

## Testing

```bash
./mvnw test
```

The `test` profile uses in-memory H2 in PostgreSQL compatibility mode, so
PostgreSQL need not be running. Covers entity, service, and full HTTP layers
(MockMvc against the real database, JPQL and exception handler).

## Status — what is and is not wired

- Backend REST API — implemented and tested.
- Frontend — a separate Angular/browser-extension app that stores videos locally
  and does **not** call this API. Its own README describes connecting the two as
  future work.

## Troubleshooting

**Port already in use** — set `PORT`, or stop the other process.

**Database connection refused** — confirm the PostgreSQL service is running and
listening on port 5432, then check `DB_URL` points at the right host and port.

**Password authentication failed** — the `postgres` user needs the password this
project expects. Either set `DB_PASSWORD` to the real one, or update the
user's password locally (`ALTER USER postgres WITH PASSWORD 'password';`).

**H2-vs-PostgreSQL differences in tests** — the test profile is H2 in
PostgreSQL mode, not real PostgreSQL. DDL and simple SQL behave the same, but
vendor-specific features are not exercised.

**Wrapper fails on a fresh checkout** — `chmod +x mvnw`.
