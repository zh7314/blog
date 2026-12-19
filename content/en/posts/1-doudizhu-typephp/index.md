---
title: "doudizhu-typephp"
date: 2026-12-17
weight: 1
slug: "doudizhu-typephp"
description: "A full-stack 3D Dou Dizhu game: Three.js frontend + TypePHP/Swoole AOT backend, single-player AI and real-time online play over WebSocket"
---

# doudizhu-typephp

## Project URL: https://github.com/zh7314/doudizhu-typephp

A 3D Dou Dizhu (Fight the Landlord) full-stack project: **Three.js frontend (`web_ui`) + TypePHP/Swoole AOT backend (`ddz-typephp`)**. Single-player mode pits you against two AI opponents; online mode lets three real players battle in real time over WebSocket (with server-authoritative card-play validation).

| Directory | Description |
| --- | --- |
| `web_ui/` | Frontend: Three.js 3D card table + HUD + single-player AI + online lobby/network layer |
| `ddz-typephp/` | Backend: TypePHP Skeleton (Swoole AOT binary), including room/match services for Dou Dizhu and static asset hosting |
| `images/` | UI screenshots (start, match, result, rules, online lobby, online match) |

## Quick Start

**Start the backend (serves the frontend pages as well, port 9501)**

```bash
cd ddz-typephp
docker compose up -d --build app
# Open http://localhost:9501/ in a browser  (HTTP / WebSocket share the same port and origin)
```

**Redeploy after changing the frontend**

```bash
cd web_ui
npm install
npm run build          # generates dist/: index.html + styles.css + game.js (auto-refreshes ?v=)
Copy-Item dist\* ..\ddz-typephp\public\ -Recurse -Force
# The container mounts public/ read-only, so copying is enough: refresh the page, no container restart needed
```

## UI Preview

**Start page**

![Start page](images/start.png)

**Match**

![Match](images/play.png)

**Result page**

![Result page](images/result.png)

**Rules**

![Rules](images/rules.png)

**Online lobby**

![Online lobby](images/lobby.png)

**Online match**

![Online match](images/online.png)

---

## Frontend: `web_ui` (excerpted from web_ui/README.md)

A 3D Dou Dizhu game that runs straight in the browser. The build output is an IIFE bundle, `dist/game.js`; single-player mode needs no server at all — just double-click `index.html` to play offline. Online mode connects to the backend's `/ws` endpoint on port 9501.

- **Quick start**: For single-player, double-click `index.html`, or run `npm run serve` → `http://localhost:5173` (single-player only). For online play, open `http://localhost:9501/`, click "Online Battle" on the home page → enter a nickname to join the lobby → create a room or join with a 6-digit room code; the game starts automatically once 3 players are seated.
- **Gameplay**: Bidding starts the round (the first bidder becomes the landlord and takes the 3 hole cards; if all three pass, the cards are redealt, and after at most 3 rounds the landlord is assigned by hand strength); click a hand card to select/deselect it, then click "Play" or "Hint"; bombs, rocket (king bomb) and spring double the score; scores are persisted in `localStorage`; the top-right corner lets you toggle sound effects, view the rules and restart.
- **Features**:
  - 3D card table: felt round table + gold rim + procedurally generated suit medallion, with ambient-light reflections, floating dust particles and shadows.
  - Procedural cards: all 54 faces are drawn with Canvas (corner index, rank, suit, gold frame, paper grain, gold emblem on the card back, vertical "JOKER" lettering for the red and black jokers).
  - Complete animation set: dealing flight, hole-card flip, selected-card lift, card-play parabola, showdown reveal, settlement confetti — all backed by a built-in tweening library.
  - Full ruleset: single/pair/triple, triple with single/pair, straight, consecutive pairs, airplane with wings, four with two singles/two pairs, bomb, rocket. Judgement and legal-move enumeration live in `src/rules.js` with unit tests.
  - AI opponents: greedy evaluation based on "remaining number of plays"; they do not outbid a partner, drop a bomb when in danger, play out when they can go out, and also weigh hand strength when bidding for landlord.
  - Online play: ticket fetch → `auth.login` → request/response correlation; create/join by room code, seat ready, auto-start at 3 players, auto-play (trusteeship) on countdown timeout, auto-reconnect on disconnect with `ddz.sync` state recovery, real-time RTT latency badge.
  - UI: dark green + champagne gold glassmorphism HUD, three-player info panels, play bubbles, toasts, start page, rules page, result page, online lobby, adapting to window aspect ratio.
- **Development commands**:

| Command | Purpose |
| --- | --- |
| `npm run build` | `src/*.js` → `dist/game.js` (also assembles `dist/index.html` and `dist/styles.css`, and refreshes `?v=`) |
| `npm run watch` | Rebuild automatically on change |
| `npm test` | Rule-engine unit tests (`node --test`) |
| `npm run serve` | Local static server (5173) |

  The only dependencies are `three` (0.181) and `esbuild` — no framework. After editing source files you must run `npm run build` (or keep `watch` running).

- **Directory layout**: `index.html` / `styles.css` (page and styles), `build.mjs` (esbuild bundling), `server.mjs` (local static server), `src/` (`main.js` main controller, `lobby.js` online lobby, `net.js` network layer, `rules.js` rules, `ai.js` AI, `stage.js` 3D scene, `cards3d.js` card factory, `textures.js` procedural textures, `anim.js` tweening, `ui.js` HUD, `audio.js` WebAudio sound effects), `test/rules.test.js`, `dist/game.js`.
- **Debug parameters**: `?table=1` shows only the card table, `?auto=1` starts a round automatically, `?bot=1` hands everything to the AI, `?fast=1` fast-forwards tweens, `?debug=1` shows the state panel; `?api=` / `?ws=` override the backend address. `window.__DDZ__` exposes `G / ui / stage / animator`.
- **Notes**: The AI uses heuristic evaluation (not search-based); the online mode is server-authoritative, and opening several tabs in the same browser is enough for a local three-player test (`uid` is isolated per tab); there is no account system and single-player scores stay local only; sound effects are synthesized in real time by WebAudio, with no audio files.

## Backend: `ddz-typephp` (excerpted from ddz-typephp/README.md)

The skeleton = **TypePHP (Swoole's official PHP AOT compiler) + Swoole**, with an API style aligned to webman: business code in `app/`, configuration in `config/`, handlers registered in the route table. On top of it, this project hosts the Dou Dizhu online room/match services (`app/Game`, `app/WebSocket`) and serves the game frontend under `public/`.

### Framework Design

- **Three hard constraints**: in bin mode the global scope allows declarations only (configuration consists entirely of `final class` + constants/static methods, and the only entry point is `main()` in `main.php`); strict types and native types map directly to C++; no code is loaded at runtime — classes are statically linked at compile time.
- **Layering**: `app/` (Controller / Service / Middleware / Server / Tcp / WebSocket / Timer / Event / Listener / Wire) → `vendor/typephp-skeleton-core/` (18 component packages: kernel, http, route, server, database, orm, schema, redis, cache, session, validation, event, rate-limiter, captcha, cors, log, config, contracts) → contracts + PHP native + ext. Dependencies point strictly downward; only the `kernel` composition root may depend on everything.
- **Request pipeline** (`Kernel\App::handle()`, the same path in development and in the binary): ① direct static-file serving → ② pre-routing middleware (CORS preflight short-circuits here) → ③ route matching (404 fallback / 405 + Allow) → ④ middleware onion (global → controller → route → method) → ⑤ parameter injection (`{id:\d+}` converted by type) → ⑥ return values normalized to `{"code":0,"data":...}`, with exceptions wrapped into a unified error body by the ExceptionHandler.
- **Wiring**: no runtime container and no reflection. `php tools/wire/generate.php` reads `app/Wire/Providers.php` and `config/Route.php` and generates `app/Generated/Wire.php` (explicit `new` calls, committed to the repository); `--check` only verifies without writing to disk.
- **Process model**: 1 master + N workers (`Swoole\Http\Server`); port 9501 multiplexes by path — `/` HTTP, `/ws` WebSocket, `/events` SSE; TCP uses a separate port 9502; graceful shutdown on SIGTERM; Redis handles cross-replica relay (`sse:relay` / `ws:relay`) plus cache/session, and falls back automatically to local-replica-only delivery when unreachable.
- **Configuration**: `Config\Xxx::CONST` provides defaults, overridable via the `TYPEPHP_SKELETON_` prefix plus the key path; everything is read through `Config\Repository::get()`, and unregistered keys log a warning.
- **Extension points**: to add an endpoint, edit `Config\Route::routes()`; to add middleware, implement `Contracts\MiddlewareInterface` and register it in one of the four layers of `Config\Middleware` (preRouting / global / controllers / methods); to add a controller dependency, declare it in `App\Wire\Providers` and re-run the Wire generator; generic capabilities are pushed down into component packages.
- **Deliberately absent**: runtime container/reflection, `return [...]` config files, multi-replica `SO_REUSEPORT`, and third-party libraries that rely on `eval` or dynamic includes.

### Build and Run

The two build pipelines never share artifacts:

| Command | Build location | Artifact destination |
| --- | --- | --- |
| `docker compose up -d --build app` | Image builder stage | Inside the image only, at `/app/typephp-app` — invisible on the host |
| `docker compose --profile aot run --rm dist` | One-off container running `compile.sh` | Host `dist/typephp-app-<YYYYmmdd-HHMMSS>` |

```bash
docker compose --profile aot run --rm dist     # 1. Compile sources → dist/typephp-app-<timestamp> (optional)
docker compose up -d --build app               # 2. Build the image + start the container (port 9501 by default)
curl -s http://localhost:9501/doctor           # 3. Verify
```

### API Overview

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/doctor` | Runtime self-check: PHP version / SAPI / extensions / worker status |
| GET | `/api/test/random` | Pure-compute path (route → controller → JSON) |
| GET | `/api/test/admin` | Data path: connection pool → PDO → one random row from `typephp_test.admin` (requires enabling the commented-out mysql80) |
| GET | `/api/test/static` | Static-file path: `public/test/demo.html` |
| WS | `/ws` | WebSocket, sharing the 9501 listener with HTTP (Dou Dizhu online play uses this) |
| GET | `/events` | SSE long-lived connection (15s heartbeat) |
| TCP | `9502` | `line`-framed echo: `ping`→`pong`, `quit` closes, anything else replies `echo:<frame>`; max frame size 64KB (not mapped in compose; add `9502:9502` yourself on the host) |

Unified responses: success `{"code":0,"data":{...}}`, failure `{"code":<http status code>,"message":"..."}`; 404/405, OPTIONS 204 + CORS headers (pre-routing middleware).

### Dependent Services

**Currently compose enables only one dependent service, `redis`** (`app` waits for it to become healthy via `depends_on`):

| Service | Image | Host port | In-container address | Purpose |
| --- | --- | --- | --- | --- |
| `redis` | `redis:7-alpine` | 6379 | `redis:6379` | SSE/WS cross-replica relay, cache, session |

The service name must not be changed (`config/Redis.php` hard-codes `redis` as the default host). When Redis is unavailable the application automatically degrades to "deliver to local replica only"; the API itself is unaffected.

`mysql80` (MySQL 8.0, used by the `/api/test/admin` data path) is commented out as a whole block in `docker-compose.yml` and is not started by default; uncomment it only when you need that test endpoint. In that case the service name must be `mysql80`; the init SQL runs only once, when the data directory is empty (to change the SQL, run `docker compose down` → `docker volume rm ddz-mysql80` → `docker compose up -d`, which wipes the data).