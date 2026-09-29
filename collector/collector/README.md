# Media Collector API

## Author: Frank Mogashoa

Spring Boot 4 REST API backed by **native** PostgreSQL. Saves videos and files
them into named collections, with paginated search. This is the backend the
VideoVault extension and the Angular preview both talk to.

> **Docker is not used and is not required.** Everything runs against the
> PostgreSQL installation already on the machine.

## Ports

| Service | Port |
| --- | --- |
| PostgreSQL | `5432` |
| Spring Boot (this API) | `8080` |
| Angular preview | `8081` |

## Requirements

- Java 17+
- PostgreSQL, installed natively on Windows (no Docker)
- Maven wrapper included (`mvnw`)

## Local setup

1. **Start PostgreSQL** so it accepts connections on `localhost:5432`.
2. **Create the database** once (skip if it already exists):

   ```bash
   psql -U postgres -c "CREATE DATABASE media_collector;"
   ```

3. **Start the API:**

   ```bash
   ./mvnw spring-boot:run
   ```

4. **Verify** it reached PostgreSQL — the first lines of the log are the proof:

   ```
   [DATABASE] PostgreSQL connection established
   [DATABASE] Host: localhost
   [DATABASE] Port: 5432
   [DATABASE] Database: media_collector
   [DATABASE] Existing Video records: 0
   [DATABASE] Creating development seed records
   [DATABASE] Seed record created - ID: 3f2a...
   [DATABASE] Seed record created - ID: 91b7...
   [DATABASE] Development seed initialization completed - created: 2 of 2
   ```

   ```bash
   curl http://localhost:8080/api/videos
   ```

The application defaults to: URL `jdbc:postgresql://localhost:5432/media_collector`,
user `postgres`, API port `8080`. Override the database settings with `DB_URL`,
`DB_USERNAME` and `DB_PASSWORD` — see [Configuration](#configuration).

The wrapper may need its executable bit restored in a fresh checkout:

```bash
chmod +x mvnw
```

### Port 8080 conflict

`httpd.exe` from **EDB Postgres Enterprise Manager** (the `PEMHTTPD-x64` Windows
service, `C:\Program Files\edb\pem\...`) ships configured to listen on **8080**,
which collides with this API. It is *not* the database — the database is the
separate `postgresql-x64-18` service on **5432**, and this project never talks to
PEM.

`scripts/free-port-8080.ps1` stops the service and sets it to **Manual** (not
Disabled, and not uninstalled — restart it with `Start-Service PEMHTTPD-x64`).
It needs an elevated PowerShell:

```powershell
# from an Administrator PowerShell, at the repository root
.\scripts\free-port-8080.ps1
```

To undo: `Set-Service PEMHTTPD-x64 -StartupType Automatic` (or re-install EDB PEM).

## Configuration

All settings have working defaults; override with environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `SPRING_PROFILES_ACTIVE` | *(unset → `dev`)* | Profile; anything but `dev` disables the verbose trace and seed data |
| `DB_URL` | `jdbc:postgresql://localhost:5432/media_collector` | JDBC URL |
| `DB_USERNAME` | `postgres` | Database user |
| `DB_PASSWORD` | *(local dev default)* | Database password |
| `DB_POOL_SIZE` | `10` | Hikari max pool size |
| `DB_POOL_MIN_IDLE` | `2` | Hikari min idle |
| `DDL_AUTO` | `update` | Hibernate schema strategy |
| `PORT` | `8080` | HTTP port |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:8081,http://127.0.0.1:8081,chrome-extension://*` | Comma-separated allow-list, or `*` |
| `LOG_LEVEL` | `INFO` | Root and app log level |
| `FLOW_LOG_LEVEL` | `INFO` | Level of the `[HTTP]`/`[CONTROLLER]`/`[SERVICE]`/`[DATABASE]` trace |
| `HIBERNATE_SQL_LOG` | `OFF` (`DEBUG` in `dev`) | Level for generated SQL |
| `HIBERNATE_BIND_LOG` | `OFF` (`TRACE` in `dev`) | Level for bound SQL parameters |
| `HIBERNATE_FORMAT_SQL` | `false` (`true` in `dev`) | Pretty-print SQL |
| `HIBERNATE_BATCH_SIZE` | `20` | JDBC batch size |
| `SEED_DATA_ENABLED` | `true` in `dev` | Insert the two development seed records |

In production set `DDL_AUTO=validate`, manage schema with migrations, and run
with `SPRING_PROFILES_ACTIVE=prod` so neither the request trace nor the sample
rows are ever activated.

## Profiles

| Profile | Purpose |
| --- | --- |
| `dev` | **Default.** Verbose `[HTTP]`/`[CONTROLLER]`/`[SERVICE]`/`[DATABASE]` trace, Hibernate SQL + bound parameters, and the two development seed records. |
| `test` | In-memory H2 in PostgreSQL mode. Seed data is *not* active — it is bound to `dev` only. |
| *(any other)* | Standard quiet logging, no seed data. This is what a deployment should use. |

`dev` is the **default** profile (`spring.profiles.default`), so a plain
`./mvnw spring-boot:run` gets the full trace. Set `SPRING_PROFILES_ACTIVE=prod`
to turn it off.

## Development logging

With `dev` active, a single `POST /api/videos` prints one continuous trace in
the Spring Boot terminal:

```
[HTTP] POST /api/videos
[CONTROLLER] Request received for POST /api/videos
[CONTROLLER] Creating video
[SERVICE] Starting createVideo
[DATABASE] Checking for an existing Video with the same URL
[SERVICE] Video URL validated
[SERVICE] Saving video
[DATABASE] Saving Video entity
org.hibernate.SQL   insert into videos (...) values (?,?,?,?,?,?,?)
org.hibernate.orm.jdbc.bind  binding parameter [1] ...
[DATABASE] INSERT completed - ID: 3f2a...
[SERVICE] Video saved - ID: 3f2a...
[CONTROLLER] Video created successfully - ID: 3f2a...
[HTTP] Response 201 CREATED
[HTTP] Duration: 42 ms
```

The four tagged loggers are separate Logback loggers (`HTTP`, `CONTROLLER`,
`SERVICE`, `DATABASE`) wired to a message-only appender in
`logback-spring.xml`, which is why the trace is not buried under timestamps and
level names. Outside `dev` they fall through to the normal console pattern.

**Nothing sensitive is logged.** The HTTP filter records only the method, path,
`Origin` and status — never headers, cookies, `Authorization`, query strings or
request bodies. The database logger prints only host, port, database name,
counts and generated identifiers — never a password or a media URL. A
connection failure logs the exception *type* and a diagnostic hint; the stack
trace goes to `DEBUG`.

## Development seed data

On first start in `dev`, two sample rows are inserted into the existing `videos`
table so it is immediately provable that Spring Boot is persisting to the real
PostgreSQL instance, and so the VideoVault library is not empty:

| Title | URL | Platform |
| --- | --- | --- |
| `Media Collector Development Seed 1` | `https://dev.example.com/media-collector/development-seed-1.mp4` | `Development` |
| `Media Collector Development Seed 2` | `https://dev.example.com/media-collector/development-seed-2.mp4` | `Development` |

`example.com` is IANA-reserved and cannot be registered, so a seed row can never
point at real media.

- **Development only** — bound to `@Profile("dev")`. A deployment never sees them.
  `NoSeedOutsideDevProfileTest` pins this.
- **Idempotent** — keyed on the seed URL, the same key `VideoService.create` uses
  for duplicate detection. Restarting creates nothing; a run that died midway is
  completed on the next start without touching the rows that succeeded.
- **No new persistence model** — written through the existing `VideoService`, into
  the existing `videos` table. `DevelopmentDataSeederTest` covers first run,
  repeat runs, partial repair, and coexistence with real saved videos.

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

`./mvnw clean test` currently runs **51 tests, all passing**, including
`DevelopmentDataSeederTest` (first run, repeat runs, partial repair, coexistence
with real saved videos) and `NoSeedOutsideDevProfileTest` (the seeder is not a
bean outside `dev`).

## Status — what is and is not wired

- Backend REST API — implemented and tested.
- Frontend — **wired**. The VideoVault UI, whether loaded as the browser
  extension or through the Angular preview on `:8081`, calls this API through
  `js/api.js` → `js/remote.js` → `js/storage.js`. The server is the source of
  truth; `chrome.storage.local` holds only a failure queue and a render cache.
- Saving by link (`POST /api/videos`) — works end to end, confirmed against the
  real PostgreSQL instance.
- Authentication — still absent, see [Security](#security).

## Troubleshooting

**Port already in use** — see [Port 8080 conflict](#port-8080-conflict) above.

**Database connection refused** — confirm the PostgreSQL service is running and
listening on port 5432, then check `DB_URL` points at the right host and port.
A wrong `DB_URL` usually fails during Hibernate's dialect resolution, before
`DatabaseStartupLogger` runs, with a message like
`Connection to localhost:5499 refused. Check that the hostname and port are
correct…`. Neither message contains the password.

**Password authentication failed** — the `postgres` user needs the password this
project expects. Either set `DB_PASSWORD` to the real one, or update the
user's password locally (`ALTER USER postgres WITH PASSWORD 'password';`).

**H2-vs-PostgreSQL differences in tests** — the test profile is H2 in
PostgreSQL mode, not real PostgreSQL. DDL and simple SQL behave the same, but
vendor-specific features are not exercised.

**Wrapper fails on a fresh checkout** — `chmod +x mvnw`.
