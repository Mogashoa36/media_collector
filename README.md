# Media Collector

Local development launcher and run guide.

This repository contains a **Spring Boot** REST API and an **Angular** app that
hosts the VideoVault UI. This README covers how to start them from a terminal.

## Project layout

| Part | Path | Stack | Port |
| --- | --- | --- | --- |
| Backend | `collector/collector` | Spring Boot 4.1.1, Java 17, Maven wrapper | `8080` |
| Frontend | `collector_front/collector_frontend` | Angular 21 (standalone) | `8081` |
| Database | — | PostgreSQL (native, no Docker) | `5432` |

The two services are started independently and run side by side. They are not
required for each other in order to start.

## Requirements

- **Java 17+** (verified working with Temurin 17)
- **Node.js + npm** (verified working with Node 22 / npm 10)
- **Maven** — *not* required globally; the backend uses the bundled Maven
  wrapper (`mvnw.cmd`).
- **PostgreSQL** running on `localhost:5432`, with a database named
  `media_collector` (see the backend README for the one-time `CREATE DATABASE`).

## Quick start

From the project root (`media_collector`), in PowerShell:

```powershell
.\run-dev.ps1
```

This:

1. Resolves the project root from the script's own location, so it works from
   **any** current directory.
2. Validates that `java`, `node`, `npm` and the Maven wrapper exist.
3. Validates the backend and frontend directories.
4. Installs frontend dependencies if `node_modules` is missing
   (pass `-InstallFrontend` to force a reinstall).
5. Opens two terminal windows and starts each service:

   | Window title | Command | URL |
   | --- | --- | --- |
   | `Media Collector - Backend` | `.\mvnw.cmd spring-boot:run` | <http://localhost:8080/api> |
   | `Media Collector - Frontend` | `npm start` (`ng serve`) | <http://localhost:8081/> |

The backend can take around 30 seconds on the first start while Maven compiles
and Spring Boot boots. The frontend needs a moment to compile on first serve.

### Stop everything

```powershell
.\stop-dev.ps1
```

This stops only the processes listening on the two dev ports (8080 and 8081),
so unrelated Java/Node/npm processes from other applications are left running.

## Alternative: the `scripts/` helper commands

If you prefer `cmd`-style scripts (run from anywhere; paths are resolved
relative to each script):

| Command | Effect |
| --- | --- |
| `scripts\start-backend.cmd` | Start the backend in the current window (`mvnw.cmd spring-boot:run`). |
| `scripts\start-frontend.cmd` | Start the Angular dev server in the current window (`npm start`). |
| `scripts\start-all.cmd` | Start both in the background, logging to `.logs\backend.log` and `.logs\frontend.log`. |
| `scripts\stop-all.cmd` | Stop whatever is listening on ports 8080 and 8081. |

## Manual startup

Backend:

```powershell
cd collector\collector
.\mvnw.cmd spring-boot:run
```

Frontend:

```powershell
cd collector_front\collector_frontend
npm install     # only if node_modules is missing
npm start
```

## Verify it is running

```powershell
curl http://localhost:8080/api/videos   # backend REST API
start http://localhost:8081/            # Angular preview
```

## Notes and prerequisites

- **PostgreSQL must be running.** The backend connects on startup. If the
  database is unreachable the backend window will show a connection error.
- **Port 8080 conflict:** EDB Postgres Enterprise Manager ships a service
  (`PEMHTTPD-x64`) that can hold port 8080. See
  `collector/collector/README.md` and `scripts/free-port-8080.ps1`.
- **Backend tests** run against in-memory H2, so they do not need PostgreSQL:
  `cd collector\collector; .\mvnw.cmd test`.
- **Frontend build:** `cd collector_front\collector_frontend; npm run build`.

For deeper detail on each service, see:

- [`collector/collector/README.md`](collector/collector/README.md)
- [`collector_front/collector_frontend/README.md`](collector_front/collector_frontend/README.md)
