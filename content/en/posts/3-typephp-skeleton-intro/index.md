---
title: "TypePHP Skeleton Framework Introduction"
date: 2026-12-17
weight: 3
slug: "typephp-skeleton-intro"
description: "An AOT-compiled persistent-process web framework skeleton on TypePHP + Swoole: design, performance profile and boundaries"
---

# TypePHP Skeleton Framework Introduction


**https://github.com/zh7314/typephp-skeleton — try it and see TypePHP compilation in action**


> A persistent-process web framework skeleton built on TypePHP (Swoole's official PHP AOT compiler) + Swoole, with an API style aligned to webman.
> This article is for people encountering the repository for the first time: what it is, how it is designed, what it can do, how fast it is, and what to stay away from.
> For detailed conventions see `docs/开发与组件规范.md`, for building and running see `docs/Docker运行说明.md`, and for process-model trade-offs see `docs/Swoole多核与进程模型.md`.

## 1. Positioning in One Sentence

**A PHP web framework skeleton whose first rule is "it must compile into a native binary" — runtime behaviour comes second.**

- Foundation: TypePHP (the `tpc` compiler, which compiles PHP 8.4 into C++ → a native executable) + Swoole (coroutines, event loop, multiprocessing).
- Shape: business code in `app/`, configuration in `config/`, handlers registered in `config/Route.php`; everything else (routing, middleware, DB, logging, cache, session, events, rate limiting, CAPTCHA, WS/SSE/TCP, scheduled tasks) is handled by the framework.
- Style: the API mirrors webman 2.2.3, but **the implementation is fully rewritten** — because many of the PHP dynamic features webman relies on do not exist under AOT.
- It is not: a CMS, not a phpMyAdmin clone (that goal was dropped on 2026-12-02), not a Laravel replacement.

The repository is simultaneously a **component library + build chain + quality gate**: 18 first-party component packages sit under `vendor/typephp-skeleton-core/` in standard Composer package layout and can each be split out and released independently.

## 2. Why It Exists

### 2.1 Persistent Processes Are an Order-of-Magnitude Leap

Traditional FPM bootstraps the framework on every request (loading classes, opening connections, parsing configuration); a persistent process spreads those costs over the lifetime of the process. In the same-machine comparison of six frameworks, even the slowest persistent stack is dozens of times faster than FPM: **the gap between 20,000 RPS and a few hundred RPS comes from "whether the framework is bootstrapped per request", not from the language**.

### 2.2 What AOT Brings Is Determinism and a Distribution Form

- AOT-incompatible code is caught at compile time, so problems surface during the build rather than in some request.
- The artifact is a **5.8 MB native binary** (portable package including runtime dependencies), independent of the host PHP and its extensions.
- There is no "interpreter-only" code path: the development-time `php -S` and the production binary share the same `Kernel\App::handle()`.

### 2.3 Where It Stands Among Peers

With the same three endpoints `random / admin / static` and the same six-stack comparison on one machine (Docker Desktop VMM, nine-metric mean):

| Stack | Nine-metric mean RPS | random (gst) | admin (gst) | static (gst) |
|---|---|---|---|---|
| webman-event | 19,342 | 24,705 | **12,183** | 23,881 |
| laravel-rust | 17,238 | **26,959** | 8,146 | 17,096 |
| **typephp** | **17,537** | 26,347 | 10,433 | 22,258 |
| laravel-go | 16,941 | 25,128 | 6,683 | 23,286 |
| webman-swoole | 15,675 | 17,861 | 6,725 | 19,382 |
| hyperf | 13,607 | 16,996 | 8,457 | 15,024 |

How to read this matters:

- **random (pure computation), first tier**: rust / typephp / go all sit at 25k–27k, within noise of each other.
- **admin (one MySQL round trip per request), second tier**: webman-event takes first place thanks to the shortest path ("8 workers each holding one PDO connection, synchronous blocking"); typephp is next at 10.4k.
- **There is no all-round winner.** The endpoint type flips the ranking, so when choosing, first ask "what workload will it run" (see `docs/六框架压测白皮书.md` §7 for details).

## 3. Three Hard Constraints

Every place where the framework differs from an ordinary PHP framework can be traced back to an AOT constraint.

| Constraint | Direct consequence |
|---|---|
| In bin mode the **global scope allows declarations only**; executable code must live inside functions/methods | Config files cannot `return [...]`; `config/*.php` are all `final class` + class constants/static methods; the only entry point is a single `main()` in `main.php` |
| Strict types are always on, and native types map directly to C++ | Full `declare(strict_types=1)`; parameter/return types are fixed; no union-type parameters, reference rebinding, `extract()`, `Closure::bind` or similar dynamic constructs |
| At runtime there is no such thing as "loading code" | Classes are statically linked at compile time; `support/Autoload.php` serves only development-time `php -S`; runtime relies on **build-time generated wiring code** |

There is one more admission rule: **third-party libraries have only two channels** — pure PHP libraries that `tpc` can compile go into `sources`; only those that genuinely cannot be AOT-compiled take the official `embedded-files` route (with no native optimization, and the main path must not depend on them). Anything that fits neither is out; the capability is built in-house. That is also why the ORM is written from scratch instead of pulling in Eloquent.

## 4. Architecture

### 4.1 Layering and Dependency Direction

```
app/                            Business layer: Controller / Service / Middleware / Server / Tcp /
  │                             WebSocket / Timer / Event / Listener / Wire
  │                             May depend downward only
vendor/typephp-skeleton-core/   18 first-party component packages (+ console, planned)
  │                             May depend downward only
contracts (contract package) + PHP native + ext
```

Rule: component packages must not depend upward on `app`, `Config\` or `Support\`; between components only `contracts` is recognized by default, and cross-component collaboration is wired by `app`. `kernel` is the sole composition root and may depend on every component. The dependency direction is enforced by `scripts/check-deps.ps1` (composer declarations ⊆ allow list, `use` ⊆ declarations).

### 4.2 Component Packages

| Package | Responsibility |
|---|---|
| `contracts` | Request/Response value objects and all interfaces |
| `http` | Swoole request/response adaptation, Header/Cookie, uploaded files, MIME |
| `route` | Route collection, parameter matching, groups, naming, 405/fallback, URL generation |
| `kernel` | App pipeline, controller invocation, return-value normalization, exception handling |
| `server` | HTTP/WS/TCP/SSE listeners, connection registry, Timer, graceful shutdown |
| `config` | Dot-path configuration access; class constants + `TYPEPHP_SKELETON_*` overrides |
| `log` | Channel-based logging, file handler, flush on shutdown |
| `cors` | CORS middleware (mounted before routing; preflight returns 204 directly) |
| `database` | PDO coroutine connection pool, transactions, multiple profiles, SQL log/slow queries |
| `orm` | Query builder, Model, relations/eager loading, Paginator |
| `schema` | information_schema reading (version-capability aware for 5.7 / 8.0 / 8.4 / 9.x) |
| `redis` | RESP client (coroutine sockets), connection pool, publish/subscribe |
| `cache` | array / file / redis stores |
| `session` | Session management, cookie policy, file/redis handlers |
| `validation` | 18 built-in rules, dot-path fields, exception objects |
| `event` | Typed events + listener classes + stop propagation |
| `rate-limiter` | Fixed window, in-process / Redis stores, 429 semantics |
| `captcha` | Pure-PHP SVG graphic / arithmetic CAPTCHA (no GD dependency), one-time validation |

### 4.3 How a Request Flows

`Kernel\App::handle()` is the single entry point, shared by development and the binary:

```
① Static files       public/ hit → sendfile (degrades to readfile under php -S), bypasses routing
② Pre-routing middleware  CORS preflight short-circuits here (must run before 405/404)
③ Route matching     no match → fallback / 404; path matches but method does not → 405 + Allow
④ Middleware onion   global → controller → route → method (array order within a layer)
⑤ Parameter injection  {id:\d+} matched by name, converted to the declared type, injected into the controller method
⑥ Return normalization  array/object → {"code":0,"data":...}; exception → unified error body
```

Two details easy to trip over: **404 does not run global middleware by default** (unless a fallback is registered), so CORS headers for 404 can only be added in ②; the middleware chain is cached by "`class::method` + the class name in each layer" (max 512 entries) and is not rebuilt per request in a persistent process.

### 4.4 Wiring: Generated at Build Time, Zero Reflection at Runtime

There is no container and no runtime reflective injection. `php tools/wire/generate.php` reads `app/Wire/Providers.php` (one static method = one type) and `config/Route.php`, computes the dependency closure starting from the controllers in the route table, and generates `app/Generated/Wire.php`:

```php
$indexController = new \App\Controller\IndexController();
$adminRepository = \App\Wire\Providers::adminRepository();
$testController  = \App\Wire\Providers::testController($adminRepository);
```

The generated file is committed to the repository; each worker constructs it once on startup and only reads it during requests. Missing or cyclic dependencies fail at the **generation stage** instead of waiting for some request to return 500; `--check` is the validate-only variant that does not write to disk. The cost is that dependency changes require manually re-running the generator — a deliberate trade: zero runtime reflection in exchange for an explicit dependency graph that can be compiled.

## 5. Process Model and Concurrency

There is exactly one final shape: `Swoole\Http\Server` + `worker_num` in **master/worker** mode.

```
master (Swoole C layer, accept only)
  └─ manager (spawns/reaps workers)
       ├─ worker 0..N-1   each owns an event loop + coroutine scheduler; all business logic lives here
       └─ TCP listener     separate port, addListener before fork
```

- Worker count: `min(nproc, TYPEPHP_SERVER_WORKERS_MAX)`, or hard-coded via `TYPEPHP_MASTER_WORKER_NUM`.
- Each `onRequest` runs automatically inside a coroutine (`enable_coroutine=true`), with `hook_flags=SWOOLE_HOOK_ALL`; PDO/Redis/file I/O yields the worker while waiting instead of blocking the thread.
- Handlers, connection pools, registries and relay subscriptions are all built in `onWorkerStart` — **after fork**, never shared across processes.
- One port multiplexes by path: `/` HTTP, `/ws` WebSocket, `/events` SSE; TCP listens separately on 9502.
- Cross-worker WS/SSE delivery goes through the Redis relay (`ws:relay` / `sse:relay`); when Redis is unavailable it degrades to "deliver to local replica only".
- Graceful shutdown: `max_wait_time` drains in-flight requests, long connections are actively closed in `workerStop`, and logs are flushed in `register_shutdown_function`.

### 5.1 How Database Concurrency Adds Up

It is not a thread pool; it is **one coroutine connection pool per worker**:

| Parameter | Value | Notes |
|---|---|---|
| `POOL_MIN` | 4 | Kept warm |
| `POOL_MAX` | 24 | Per-worker DB concurrency ceiling |
| `TIMEOUT_SECONDS` | 5 | Max wait for a returned connection when the pool is full; throws `PoolTimeoutException` on timeout |
| Liveness check / shrink | 30 s / 120 s | Idle connections are checked with `SELECT 1` first; closed back to `POOL_MIN` after 120 s |

So **theoretical connection count = worker count × 24**. The current compose defaults to at most 8 workers: 8 × 24 = 192, already above MySQL's default `max_connections=151` — before scaling workers you must adjust `POOL_MAX` accordingly or raise MySQL's limit. The pool is created lazily; at steady state it holds only `worker × 4` connections and only bursts fill it up.

The thread-pool route does not exist in this project: AOT artifacts are compiled as "single VM, single heap" and cannot enter ZTS thread mode (`docs/Swoole多核与进程模型.md` §20). And coroutine hooks already turn blocking calls into epoll waits, so a thread pool is not needed either.

## 6. Capability Checklist

| Domain | Capabilities |
|---|---|
| HTTP | Routing (parameters / optional segments / regex constraints), 405 + Allow, 404 fallback, named routes, URL generation, static files via sendfile + 304, gzip (when the client supports it), upload persistence |
| Middleware | Four layers (pre-routing / global / controller / method), onion model, instance caching |
| Config | Class constants + environment-variable overrides; reading an unregistered key logs a warning (typos surface immediately) |
| Logging | Channels (app/sql/…), file handler, buffering + flush on shutdown, SQL log and slow-query threshold |
| Database | Coroutine connection pool, transactions, multiple profiles, liveness checks, periodic shrink, slow queries |
| ORM | QueryBuilder, Model, relations, eager loading, Paginator |
| Schema | Database/table/column/index metadata, branching on MySQL version capabilities |
| Redis | Coroutine client + pool + pub/sub (used for relay) |
| Cache / Session | array/file/redis; session cookie policy, regenerate |
| Validation / Events / Rate limiting / CAPTCHA | 18 rules; typed events; fixed window + 429; SVG graphic and arithmetic CAPTCHA |
| Long-lived connections | WebSocket (same port, heartbeat, connection registry, cross-replica broadcast), SSE (heartbeat, reconnect, relay), native TCP (line / length_prefix framing) |
| Operations | `/doctor` runtime self-check, scheduled tasks, `max_request` recycling, graceful shutdown |

## 7. Deployment and Build

Four Docker targets, combined as needed:

| Target | Purpose | Cost |
|---|---|---|
| `toolchain` | PHP ZTS+embed, PHPX, phpy, the `tpc` compiler | ~1 hour the first time, cached afterwards |
| `builder` | `composer install` + `tpc` compilation; output lands at `/out/typephp-app` | ~44 s with cache hit |
| `runtime` (default) | Source + official Swoole image, master/worker | **~10 s** |
| `runtime-aot` | Private PHP + native binary | ~55 s with cache hit |

The two build pipelines **never share artifacts**:

- `docker compose up -d --build app` → the artifact goes only into the image at `/app/typephp-app`, invisible on the host; `dist/` remaining empty is expected.
- `docker compose --profile aot run --rm dist` → compiles to the host at `dist/typephp-app-<timestamp>` (the binary is about 5.8 MB).

The slimming figures for the runtime image: 1.13 GB → **210 MB** (the unused PHP runtime is removed, keeping only `libphp.so` + `swoole.so` + the binary).

## 8. Performance Profile

### 8.1 Three-Endpoint Baseline (master mode, 4 workers, wrk in the same netns)

| Endpoint | Path | QPS | p50 | p99 |
|---|---|---|---|---|
| `/api/test/random` | route → controller → JSON | 65,169–67,907 | 0.87–1.00 ms | 5.2–17.1 ms |
| `/api/test/static` | sendfile serving 615 B | 49,868–50,296 | 1.16–1.19 ms | 4.7–5.4 ms |
| `/api/test/admin` | pool → PDO → single MySQL row | 11,853–11,916 | 4.6–4.9 ms | 22.3–26.0 ms |

### 8.2 Where the Time Goes

- Per request: `random` 14.7 µs, `static` 20 µs, `admin` 84 µs — admin is 5.7× more expensive, and its p99 is 5× its p50, the classic queueing curve.
- One empty MySQL round trip (over the docker bridge) costs **74 µs**, while the SQL itself accounts for only 30–77 µs. The `admin` ceiling of ≈12k is set by the MySQL round trip; adding workers or coroutines does not move it.
- During the load test the app used 135% CPU and mysql80 122% CPU — together they saturate about 2.5 cores: **MySQL is a co-bottleneck**.

### 8.3 Three Counter-Intuitive Measured Findings

1. **OPcache JIT is a net negative**: disabling it improved the three PHP stacks by 17%–22%. Coroutine switching frequently invalidates JIT-compiled code, and short request paths never reach the hot-spot payoff. Removed from all stacks.
2. **`reuse_port` shows no measurable effect**: it is valid in principle (multiple LISTEN sockets are visible inside the container), but batch noise completely masks the difference (two runs of the same config with `true` differed by 13%–44%). Kept because it is harmless, not counted as an optimization.
3. **The connection pool really does reuse connections**: laravel-go opened only 20 new connections across 193,000 requests (connect rate 0.01%, 0 new MySQL-side threads); typephp opened 103 across 278,000 requests (0.04%). Raising `DB_MAX_CONNECTIONS` from 2 to 100 and re-testing left RPS and active connection count completely unchanged.

## 9. Boundaries: What It Is Not Good For

| Boundary | Reason / alternative |
|---|---|
| Runtime container, reflective injection, annotation scanning | Unavailable under AOT; use build-time Wire generation with explicit `new` |
| Configuration `return [...]`, runtime-included plugins | Global scope allows declarations only; `include` gets no caller context |
| Server-side template rendering | The framework outputs JSON / static files only; `extract()` and dynamic variables are unavailable |
| ZTS thread mode | AOT uses a single heap; crossing threads corrupts the heap (§20) |
| Arbitrary Composer packages | Must compile under `tpc`; otherwise only `embedded-files`, which the main path may not depend on |
| Eloquent / magic-method ORMs | Dynamic properties and method names fall back to Zend with no native optimization; this project's ORM is in-house |
| Very long-lived connections, massive concurrency | Each WS connection consumes a coroutine (blocking `recv()`); connection count is bounded by memory and `max_coroutine` |
| Serving static assets through the app framework | Leave it to Nginx / CDN; across all six stacks `static` reaches only 15k–24k |

## 10. Quick Start

```bash
# Start the service (includes MySQL 8.0 + Redis 7)
docker compose up -d --build app

# Self-check
curl -s http://localhost:9501/doctor
curl -s http://localhost:9501/api/test/random
curl -s http://localhost:9501/api/test/admin      # needs mysql80; creates tables and seeds data on first start
curl -s http://localhost:9501/api/test/static

# Development (PHP built-in server, no Docker needed)
php -S 127.0.0.1:8080 start.php

# Compile to a native binary → dist/typephp-app-<timestamp>
docker compose --profile aot run --rm dist

# Quality gate (local equivalent of CI)
pwsh -NoProfile -File scripts/gate.ps1 -DualDb
```

CI has two parts: `static` (composer validate / dependency direction / config keys / code style / self-check) and `phpunit` (MySQL 5.7 + 8.0 dual-database matrix); image smoke tests run on self-hosted runners, triggered manually. The repository currently has 18 packages, each with its own `tests/`, for 460+ test methods in total.

## 11. Further Reading

| To learn about | Read |
|---|---|
| Coding iron rules and component package conventions | `docs/开发与组件规范.md` |
| How the process model was chosen and what pitfalls were hit | `docs/Swoole多核与进程模型.md` |
| AOT compilation pipeline and compatibility checklist | `docs/AOT二进制编译.md`, `docs/AOT兼容性检查清单.md` |
| Docker build/run/reverse proxy | `docs/Docker运行说明.md`, `docs/nginx反向代理部署.md` |
| Unit test / smoke / load test / gate handbook | `docs/测试与压测手册.md` |
| Six-framework comparison | `docs/六框架压测白皮书.md` |
| How to choose a container backend | `docs/容器虚拟化后端选型报告.md` |
| Task breakdown and implementation progress | `docs/TypephpSkeleton框架基础建设.md` |

> Note: `docs/框架说明-完整版.md` is a historical document from before the CMS business was split out (it contains archived endpoint tables); the current skeleton's endpoints and directory layout follow the repository root `README.md`.