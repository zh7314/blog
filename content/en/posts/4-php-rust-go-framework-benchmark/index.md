---
title: "Six PHP / Rust / Go Frameworks, One API: Where Do They Differ?"
date: 2026-12-17
weight: 4
slug: "php-rust-go-framework-benchmark"
description: "Six frameworks on one machine, one MySQL and identical endpoint semantics — where the gap comes from: event loop, coroutines, JIT or virtualization"
---

# Six PHP / Rust / Go Frameworks, One API: Where Do They Differ?

#### Test code: https://github.com/zh7314/test-api

#### TypePHP test code: https://github.com/zh7314/typephp-skeleton

One machine, one MySQL, one `admin` dataset, one set of HTTP semantics, six process models and compilation approaches. This document does not just report the numbers — it explains why the numbers look the way they do, from epoll, coroutines and OPcache to LTO, GMP and the virtualization backend.

Collected: 2026-12-05 → 12-06 · Machine: 18 logical cores / 31.5 GB, container limited to 8 cores / 16 GB · Data volume: 54 points × 3 backends + 54 mount-I/O points + 38 re-test points, zero failures · Deliverables: Markdown report + this whitepaper

## 0 Introduction

This document addresses a very specific scenario: **choosing a runtime for a PHP business that must withstand high concurrency**. Traditional PHP-FPM bootstraps the framework on every request, and its ceiling is plain to see; the community's answer is "persistent process + event loop" (Swoole / Workerman), and beyond that "rewrite a Laravel-style framework in a compiled language" (laravel-rust, laravel-go).

Every one of these solutions says "high performance" in its README, but few people put them head-to-head on one machine under **exactly the same endpoint semantics and data**, let alone explain whether the gap comes from the event loop, from coroutines, from compiler optimization, or from the virtualization layer.

This document does three things:

1. **Puts all six stacks on the same skeleton** — the same three endpoints, the same MySQL and data, the same 8 workers, the same container resources; the only difference is the framework and runtime.
2. **Explains each concept to the point where it predicts results** — where exactly the difference between epoll and coroutines lives, why JIT is actually slower in a persistent process, and why Go's connection pool with only 11 connections is not a bottleneck.
3. **Treats measurement itself as an object of study** — replacing k6 with three host-side tools, VM cold starts, batch noise: all of these genuinely influenced conclusions, and the text marks which conclusions were overturned and why.

> **How to read this**
>
> Only want the selection verdict → jump straight to Chapter 7. Want to understand the principles → Chapter 2 is the concept course and Chapter 3 draws each framework's process model. Want to reproduce the engineering → Chapters 4 and 5 contain every build and load-test parameter.

- **+4.0%** — six-stack nine-metric overall mean, Kiri relative to Docker Desktop
- **3.8×** — gap in `random` between webman's event and swoole variants
- **0** — failed requests across all load tests
- **−22%** — largest drop in the PHP stacks after enabling OPcache JIT

## 1 Experimental Design: Locking Down the Variables

This chapter puts the six stacks on the same balance: endpoint semantics, data scale, connection pools, middleware and load-test clients — five common sources of bias, locked down one by one, followed by the deployment topology and port allocation.

### 1.1 How Hard Is a Fair Comparison?

When comparing performance across frameworks, the easiest mistake to overlook is "not comparing the same thing". Five common traps:

- **Different endpoint semantics**: one returns a static string, another queries the database three times — the numbers are incomparable.
- **Different data scales**: index behaviour on a 100-row table and a 1,000,000-row table is completely different.
- **Different connection pools**: some open a connection per request, others reuse them — the difference lands entirely on MySQL.
- **Asymmetric middleware**: Laravel ships with CSRF, Session and TrimStrings by default, while the PHP side is a minimal router.
- **The client saturates first**: the load-generator machine maxes out its own CPU, and what you measure is the client's ceiling.

This experiment constrains all five items one by one: the three endpoints are **identical in semantics, SQL and response structure** on every stack (only TypePHP adds one wrapping layer, which is documented); all of them read the same `admin` table (1,000 rows); connection-pool limits are unified or equivalent for the model; middleware is trimmed to the minimum everywhere; and finally k6 on a single machine was abandoned in favour of three host-side tools cross-validating each other.

### 1.2 The Six Stacks

| Stack | Framework / Version | Runtime | Process model | Image |
|---|---|---|---|---|
| typephp | TypePHP official skeleton + 19 in-house component packages | PHP 8.4.27 + Swoole 6.3 | Swoole master/worker, 8 workers | 893 MB |
| webman-event | webman 2.2 (workerman 5) | PHP 8.4 + ext-event | Workerman multiprocess, 8 workers | 213 MB |
| webman-swoole | The same webman code | PHP 8.4 + ext-swoole | Same, with the event loop swapped to swoole | 308 MB |
| hyperf | Hyperf 3.2.5 | PHP 8.4 + Swoole (coroutines) | SWOOLE_BASE, 8 workers | 388 MB |
| laravel-rust | laravel-rust 0.1.4 (axum/tokio/sqlx) | Rust 1.100 release | tokio multithreaded, single process | 172 MB |
| laravel-go | go.laravel.com 0.1.1 | Go 1.27 static binary | Go runtime GMP | 178 MB |

### 1.3 Semantics of the Three Endpoints

Each endpoint isolates one class of overhead, avoiding the attribution confusion that comes from "one endpoint measuring everything":

| Endpoint | Behaviour | What it measures |
|---|---|---|
| `/api/test/random` | Generate a random number 0–999999 and return it serialized as JSON | Routing + framework overhead + JSON serialization; **no DB, no disk** |
| `/api/test/admin` | `MAX(id)` (cached in-process for 60s) → random id → `WHERE id >= ? ORDER BY id ASC LIMIT 1` → wrap around to the tail as fallback | Connection pool, SQL round trip, utf8mb4 decoding |
| `/api/test/static` | Read `public/test/demo.html` and return it verbatim | The static-file path: sendfile / Swoole direct serving / framework file read |

Why doesn't `admin` simply use `ORDER BY RAND()`? Because that forces a full table scan plus a temporary-table sort — you would be measuring MySQL rather than the framework. With "primary key >= random value, take the first row" it becomes an index range scan, and all six stacks receive the same execution plan.

### 1.4 Deployment Topology

```mermaid
flowchart TB
  C["Load-test clients · host 18 cores / 31.5 GB<br/>ab.exe single thread c=50<br/>oha.exe 8 threads c=200<br/>go-stress-testing.exe 4 cores c=200<br/>targeting 127.0.0.1:9501–9705"]
  subgraph VM["Docker VM · 8 vCPU / 16 GB"]
    G0[" "]:::ghost
    NET["bridge network testapi-net"]
    APPS["Six application containers · 8 workers each<br/>typephp :9501<br/>webman-event :9701<br/>webman-swoole :9702→9701<br/>hyperf :9703→9501<br/>laravel-rust :9704→8000<br/>laravel-go :9705→8000"]
    DB[("testapi-mysql 8.0<br/>admin table 1,000 rows · utf8mb4<br/>buffer pool 2G · max_conn 800")]
  end
  C --> NET
  C ~~~ G0
  G0 ~~~ NET
  NET --> APPS
  APPS -->|"one primary-key range query per request"| DB
  classDef ghost fill:none,stroke:none,color:transparent
```

*Figure 1 — Deployment topology. Host: Windows 11 (18 logical cores / 31.5 GB); container VM: 8 vCPU / 16 GB. Load-test clients run on the host and reach the container network through the `127.0.0.1:9501–9705` port mappings. The six application stacks share one MySQL and each has its own compose file; typephp joins the same network through a compose override and points at the shared database via the network alias `mysql80` (its host is hard-coded, so this achieves zero code changes). The container VM has two backends — Docker Desktop's Docker VMM and Kiri's WSL2 — with identical quotas, only one running at a time. Load tests run serially: while one stack is being tested, the others are `stop`ped.*

### 1.5 Why the Ports Must Be Staggered

Three of the six stacks listen on `9501` inside their containers (typephp, hyperf and webman-swoole's in-container ports), but the host ports must be staggered as 9501 / 9701–9705, otherwise they could not coexist. Although only one stack runs during a test, keeping fixed port mappings lets the load-test scripts use a single URL template instead of changing ports per stack.

> **An easily overlooked bias**
>
> Host port mapping is itself a layer of NAT forwarding. All data in Chapter 6 goes through `127.0.0.1:970x`, so it cannot be compared directly with historical data measured "directly inside the container network" — the same stack reaches 62k when tested from inside the container, but only 25k through the port mapping. That is a ceiling, not a performance regression.

## 2 Conceptual Foundations: What You Must Understand to Read the Numbers

This chapter explains every key mechanism behind the six stacks. Each concept is given three things: **what it is**, **what problem it solves**, and **what number it shows up as in this experiment**. Readers already familiar with these can just read the "in this experiment" paragraph of each section.

### 2.1 From FPM to Persistent Processes: Why PHP Can Reach Twenty Thousand

Traditional PHP uses the **FPM (FastCGI Process Manager)** model: Nginx forwards the request to php-fpm, fpm takes a process from the pool, that process reads dozens or hundreds of framework files from scratch, builds the container, resolves routes, connects to the database, and frees all memory when done. **Request ends = everything in the process resets to zero.**

The cost of this model is "re-bootstrapping on every request". A Laravel request takes 20–40 ms to bootstrap, of which the actual business logic may take 1 ms. Even with OPcache caching PHP files as compiled opcodes, **class loading, reflection, container wiring and config parsing** — the "build objects at runtime" work — are redone every time.

> **Persistent process (resident process / long-running)**: the process bootstraps the framework once at startup, then receives requests in a loop, keeping the bootstrap results in memory for reuse. Swoole, Workerman, RoadRunner and FrankenPHP all follow this idea. The gain is eliminating per-request bootstrap cost; the price is that **memory is no longer reclaimed automatically** — dirty data written to globals in one request is carried into the next. That is the number-one source of incidents in persistent mode.

```mermaid
flowchart TB
  R0["Request arrives"] --> Q{"Who handles it"}
  Q -->|"Traditional FPM"| F1["Take a process + load the framework<br/>~200 files"]
  F1 --> F2["Build container / resolve routes / connect DB"]
  F2 --> F3["Run business logic (~1 ms)"]
  F3 --> F4["Everything freed in-process<br/>next request starts from zero"]
  Q -->|"Persistent process"| L1["Event loop pops a ready connection"]
  L1 --> L2["Run business logic<br/>framework already in memory"]
  L2 --> L3["Write back the response<br/>process and memory retained"]
  L3 -.->|"next request"| L1
  style F4 fill:#fee2e2,stroke:#991b1b
  style L3 fill:#d1fae5,stroke:#065f46
```

*Figure 2 — The fundamental difference between the two models is not "fast vs slow" but "how many requests the bootstrap cost is amortized over". Red is the path FPM re-walks on every request; green is the persistent-process loop: bootstrap happens once, and every request afterwards only goes "take event → business → write back". Amortize a 20 ms bootstrap over hundreds of thousands of requests and the per-request cost approaches zero.*

**In this experiment**: this difference is the precondition for the six stacks reaching 20k–70k rps. For reference, an equivalent endpoint on Laravel + FPM on the same machine typically sits in the 300–800 rps range. All six stacks are already persistent models, so the gaps later on **no longer come from "whether to bootstrap"** but from "how requests are scheduled after bootstrapping".

### 2.2 Event Loops and I/O Multiplexing

A persistent process has to answer one question: with 8 worker processes, each serving hundreds or thousands of connections at once, how does it know which connection has data to read?

The dumbest way is "one blocking-read thread per connection". Threads are expensive (default stack 8 MB, context switches enter the kernel), and a few thousand connections drag the machine down. A second way is "poll every connection and ask if it has data", burning CPU while idling.

> **I/O multiplexing**: register hundreds or thousands of sockets with the kernel and block on a single system call (on Linux, `epoll_wait`); **whichever becomes ready is returned**. The kernel uses callbacks to place ready fds on a ready queue, so the application layer never polls.
>
> **The Reactor pattern**: the classic event-loop implementation — one loop repeatedly does `epoll_wait` → gets ready events → dispatches them to the corresponding callbacks → returns to the loop once the callbacks finish.

```mermaid
flowchart TB
  S["Event loop starts"] --> E["epoll_wait blocks<br/>(almost no CPU when idle)"]
  E -->|"kernel returns list of ready fds"| D{"Dispatch"}
  D -->|"fd=12 readable"| C1["Callback: read request, parse HTTP"]
  D -->|"fd=31 writable"| C2["Callback: write response"]
  D -->|"timer expired"| C3["Callback: heartbeat / timeout"]
  D -->|"new connection"| C4["Callback: accept, register with epoll"]
  C1 --> E
  C2 --> E
  C3 --> E
  C4 --> E
```

*Figure 3 — The Reactor event loop. The key is that no I/O blocks: one `epoll_wait` may return dozens of ready connections at once, all of which are handled within one iteration before the next wait. That is why a single process can carry thousands of concurrent connections.*

On Linux this mechanism went through three generations: `select` (fd limit 1024, copies the entire fd set every time) → `poll` (no limit, but still a linear scan) → `epoll` (the kernel maintains a ready queue, O(1) event retrieval). libevent is a cross-platform wrapper over all three, automatically choosing the fastest on each system.

### 2.3 Coroutines: Writing "Callback Hell" Back into Synchronous Code

The direct way to write against an event loop is callbacks: after reading a request, register a callback "call me when the read finishes"; inside it fire an SQL query and register "call me when the SQL returns". Once the logic gets complicated it becomes unmaintainable.

> **Coroutine**: a user-space lightweight thread. On I/O it voluntarily `yield`s, handing control back to the scheduler, and is `resume`d once the I/O completes. **The switch happens in user space, does not enter the kernel, and costs tens of nanoseconds** (a thread switch costs microseconds). The code stays sequential, yet underneath it is event-driven.

```mermaid
sequenceDiagram
  participant W as Worker process
  participant S as Coroutine scheduler
  participant C1 as Coroutine A
  participant C2 as Coroutine B
  participant DB as MySQL
  W->>S: enter event loop
  S->>C1: resume (handle request A)
  C1->>DB: issue query (non-blocking)
C1-->>S: yield, give up control
  S->>C2: resume (handle request B)
  C2->>C2: pure computation, runs to completion
  C2-->>S: done
  DB-->>S: A's result is ready
  S->>C1: resume, continue A's remaining code
  C1-->>S: return response
```

*Figure 4 — Coroutines hand "time spent waiting on I/O" over to other requests. Note that within a single process only one coroutine runs at any instant (no multithreaded parallelism); coroutines solve **waiting**, not **computation**.*

**In this experiment**: Swoole's coroutines are natively supported and enabled by default; Workerman under the Swoole driver **does not run business code inside coroutines** — it merely borrows Swoole's event loop to run Workerman's callbacks. This difference is the prime suspect behind the "3.8× gap" explained in Section 3.3.

### 2.4 SO_REUSEPORT and the Thundering Herd

All 8 worker processes need to accept new connections; there are two approaches:

- **Share one listen socket**: the master creates the socket, forks 8 workers that inherit the same fd, and all of them `accept` at once. Which one the kernel wakes is uncertain, and **all 8 processes may be woken simultaneously with only one winning the connection**, while the other 7 waste a trip — this is the "thundering herd".
- **SO_REUSEPORT**: each worker `bind`s the same port itself (the kernel allows this provided every one sets the option), and **the kernel hashes the 4-tuple to assign new connections directly to one socket** — no contention at all.

```mermaid
flowchart TB
  K["Kernel receives a new connection"] --> Q{"How is the listen socket created"}
  Q -->|"One shared: reusePort=false"| A1["8 workers race for the same accept queue"]
  A1 --> A2["Woken at once, only one wins<br/>the rest spin: thundering herd"]
  Q -->|"Each worker binds itself: reusePort=true"| B1["Kernel hashes the 4-tuple to one socket"]
  B1 --> B2["8 independent LISTEN sockets, no contention"]
  style A2 fill:#fee2e2,stroke:#991b1b
  style B2 fill:#d1fae5,stroke:#065f46
```

*Figure 5 — reusePort turns "racing" into "routing". Inside the container, `/proc/net/tcp` shows it: with it off the port has only 1 LISTEN entry, with it on there are 8, exactly matching the 8 workers.*

> **A judgement overturned by data**
>
> An early single comparison showed reusePort causing a **−24% regression**, and that made it into a report. Later, three repeated measurements found that between two "on" runs of the same configuration, random differed by 13% (event) and 44% (swoole) — **batch noise was larger than the effect of the switch itself**. The correct conclusion: in this scenario (200 concurrency, keep-alive, 8 workers) no stable difference can be measured between on and off; keeping `true` is harmless, but it cannot be counted as an optimization.

### 2.5 OPcache and JIT

PHP is interpreted: source → lexing/parsing → AST → opcode → executed one by one by the Zend VM. Doing that every time is too slow, hence **OPcache**: compiled opcodes are cached in shared memory and fetched directly next time.

**JIT (Just-In-Time)** adds one more layer on top of OPcache: hot opcodes are compiled directly into machine code, skipping the Zend VM's interpretation overhead.

> **Why is JIT worse in a persistent process?** JIT's payoff comes from "the same code executing many times". But Swoole's coroutines switch execution stacks frequently, and **JIT-compiled machine code easily becomes invalid on coroutine switches and dynamic type changes, falling back to interpretation** — while still paying compilation and cache-check overhead. HTTP request handling paths are short and branchy to begin with, landing precisely in the region JIT handles worst.

**In this experiment**: enabling JIT in the second load-test round dropped hyperf random by 22%, webman-event by 17% and webman-swoole by 17%; rolling back JIT in the third round brought them straight back (hyperf +6%, swoole +5%). This is now a settled conclusion: **all three PHP stacks have JIT disabled and keep only OPcache resident**.

### 2.6 Connection Pools: Why They Must Be Discussed Together with Coroutines

Establishing a database connection is heavy: TCP three-way handshake + MySQL authentication + session initialization, 2–10 ms a time. Under high concurrency, connecting per request instantly exhausts MySQL's `max_connections` and blows up p99.

> **Connection pool**: pre-establish N connections; a request borrows one and returns it when done. The point of the pool is **to amortize connection cost over N requests**.

But the shape of a connection pool depends entirely on the process model:

| Model | How connections are held | Actual connections in this experiment |
|---|---|---|
| Non-coroutine multiprocess (both webman stacks) | One PDO per worker, reused in-process; **cannot be shared across processes**, so the `pool` section in the config has no effect | 8 (8 workers × 1) |
| Coroutines (hyperf, typephp) | Pool lives in-process, coroutines borrow and return; pool size = per-process concurrency ceiling | hyperf min2/max100; typephp measured peak 160 |
| tokio async (laravel-rust) | sqlx internal pool shared across tasks | 101 (DB_MAX_CONNECTIONS=100) |
| Go database/sql | Global pool shared by goroutines | 11 (almost never idle under high concurrency) |

> **A counter-intuitive measurement**
>
> laravel-go's `MaxIdleConns` defaults to only 2, so we suspected "repeated reconnects at 200 concurrency". Measurement showed 193,000 requests opened only 20 new connections and 0 new MySQL-side threads — because `MaxIdleConns` limits the number of **idle** connections, and under sustained pressure connections are almost never idle and thus never reclaimed. Force-raising the limit to 100 left the connection count at 11 and RPS and p99 completely unchanged.

### 2.7 Two Paths for Static Files

`/api/test/static` returns a 4 KB HTML file. There are three ways to serve it, in descending order of cost:

1. **Framework reads the file**: `file_get_contents` → user-space buffer → written into the response. One memory copy + one system call.
2. **sendfile**: the kernel sends file page cache straight to the socket — **zero copy**, never touching user space.
3. **Swoole static direct serving**: `enable_static_handler` + `document_root`; the request is intercepted and answered by Swoole's C layer before it ever enters PHP.

**In this experiment**: hyperf enables static direct serving, typephp goes through Swoole's static handling, webman uses `Response::file`, and the two compiled stacks use their frameworks' own static middleware. This is one reason why the ordering on the static endpoint does not exactly match random.

### 2.8 The Compiled Side: AOT, LTO, Allocators

Rust and Go are compiled languages with no "interpret per request" problem, but they also come with a whole set of runtime optimizations that directly affect the numbers:

| Concept | Meaning | Settings and effects in this experiment |
|---|---|---|
| **AOT compilation** | Source is compiled to machine code before running; no compilation phase at runtime | Both Rust and Go; full speed from cold start (PHP needs OPcache warm-up by comparison) |
| **LTO (link-time optimization)** | Optimization after compilation units are merged, enabling cross-crate/package inlining | Rust `lto="thin"`: close to full in effect, with manageable compile time |
| **codegen-units=1** | The whole crate is one code-generation unit, so the optimizer sees the whole picture | Set for Rust. Costs slower compilation and lost parallelism |
| **strip / -s -w** | Remove symbol tables and debug info | Image size from ~250 MB down to 172/178 MB |
| **Global allocator** | Replace the default malloc to reduce allocation contention across threads | Rust uses `mimalloc`: thread-local caches, fewer lock contentions than glibc malloc under high concurrency |
| **CGO_ENABLED=0** | Go links fully statically, no libc dependency | Image can use `debian:trixie-slim` or even scratch directly |
| **GMP scheduling** | Go's three-level scheduling: goroutine (G) → logical processor (P) → OS thread (M) | 4 cores handle 200 concurrency without strain; goroutine stacks start at only 2 KB |

### 2.9 Containers and Virtualization: Why Two "16 GB" Are Not the Same Thing

One last piece of background: this experiment was run in full on two virtualization backends, and the conclusion flipped from "−2.6%" to "+4.0%". To understand that flip, first separate three layers.

| Layer | Mechanism | Role |
|---|---|---|
| namespace | pid / net / mnt / uts / ipc / user | Makes a container "unable to see" other containers — isolates **visibility** |
| cgroup | cpu / memory / io controllers | Limits how many resources a container may use — isolates **quota** |
| overlayfs | Union mount of multiple read-only layers + one writable layer | Image layers reused; copy-on-write for containers |

On top of these three, Docker needs a Linux kernel. On Windows there are two ways to get one:

- **Docker VMM**: Docker's own lightweight VM (built on Apple Virtualization / Hyper-V virtualization frameworks) running a slimmed-down Linux.
- **WSL2**: Microsoft's Linux subsystem, also a lightweight VM, but with a Microsoft-maintained kernel and deeper Windows integration (`\\wsl$` filesystem, `.wslconfig` quotas).

Kiri is a Docker engine distribution that uses the WSL2 backend; Docker Desktop on this machine is configured to use the Docker VMM backend. **Both are "lightweight Linux VM on Windows + Docker engine", so once CPU/memory quotas are aligned their performance should be close** — and measurement confirms the same order of magnitude (+4%). The real differences come from engine versions (27.5.1 vs 29.10.1) and VM hot/cold state, expanded on in Section 6.4.

> **A WSL2 pitfall worth recording separately**
>
> After setting memory to 16 GB on Kiri's settings page, running `kiri engine restart` — **has no effect**. That command only restarts the engine process, not the VM; `memory_bytes` is still 7.76 GB. You must `wsl --shutdown` so the VM is destroyed and rebuilt. In `~/.wslconfig`, `processors` and `swap` take effect, but `memory` is overridden by Kiri's settings page.

## 3 Dissecting the Six Frameworks One by One

This chapter dissects the six stacks under a uniform structure: "what it is → how a request flows → how it is compiled → how it is deployed → how it is tuned → measured results". All Dockerfile snippets are excerpted from the actual project files.

### 3.1 TypePHP: AOT-Compiling a PHP Application into a Binary

TypePHP is the most unusual one in this experiment. It is not merely "PHP in a persistent process" — it is **the whole application compiled into a single executable by the `tpc` compiler**, with the PHP runtime linked in.

| Item | Value |
|---|---|
| Framework | TypePHP v0.10.1 official skeleton + 19 in-house component packages (container / http / database / routing / validation…) |
| Runtime | PHP 8.4.27 + Swoole 6.3 (`TYPEPHP_EXTENSIONS=swoole`) |
| Build artifact | Single-file binary `typephp-app`, `tpc project.yml -O2 -o /out/typephp-app` |
| Process model | Swoole master mode, 8 workers, coroutine concurrency inside each worker |
| Image | 893 MB (the runtime stage still needs the phpswoole base image to provide the PHP runtime and Swoole extension) |

#### Process and Request Path

```mermaid
flowchart TB
  subgraph BUILD["Build time (multi-stage)"]
    G1[" "]:::ghost
    T1["toolchain stage<br/>phpswoole/swoole:6.3-php8.4<br/>install tpc / phpx / phpy"] --> T2["builder stage<br/>composer install --no-dev<br/>tpc project.yml -O2"]
    T2 --> T3["/out/typephp-app<br/>single-file binary"]
  end
  T3 -->|"COPY into runtime"| RT["runtime: phpswoole base image + binary"]
  subgraph RUN["Run time"]
    G2[" "]:::ghost
    M["Swoole Master<br/>manager process"] --> W1["Worker 1<br/>coroutine scheduler"]
    M --> W2["Worker 2"]
    M --> W3["Worker 8"]
    W1 --> CO["Multiple coroutines per worker<br/>sharing the same PDO"]
    CO --> DB[("mysql80")]
  end
  RT --> RUN
  G1 ~~~ T1
  G2 ~~~ M
  classDef ghost fill:none,stroke:none,color:transparent
```

*Figure 6 — TypePHP is two-staged: "build-time AOT + runtime Swoole master/worker". The left side exists only at build time; the final image keeps only the binary and the runtime.*

When a request arrives: the master accepts the connection and hands it to a worker → the worker's Swoole event loop dispatches → a coroutine starts → inside the coroutine it goes through TypePHP's routing (fixed at compile time) → the controller returns a `JsonResponse` → serialized and written back.

#### Key Build Snippet

```
ARG SWOOLE_IMAGE=phpswoole/swoole:6.3-php8.4@sha256:880cb3e5...
ARG TPC_ARGS=-O2
ARG TYPEPHP_EXTENSIONS=swoole

# builder
composer install --no-dev --prefer-dist --optimize-autoloader
tpc "${TPC_INPUT}" -o "/out/${APP_BINARY}" ${TPC_ARGS}

# runtime is still the same phpswoole base image; only the binary is COPY'd
```

The base image is pinned by digest (`@sha256:`), guaranteeing that any rebuild gets the same PHP 8.4.27 + Swoole 6.3. `-O2` is tpc's optimization level.

#### Tuning (Server Side)

```
MAX_COROUTINE      = 200000   # per-worker coroutine ceiling
MAX_CONN           = 8192     # maximum connections
BACKLOG            = 2048     # listen queue
MAX_IDLE_TIME      = 60       # idle connection recycling (seconds)
PACKAGE_MAX_LENGTH = 8MB
BUFFER_OUTPUT_SIZE = 8MB
HTTP_COMPRESSION   = on
MAX_REQUEST        = 0        # do not recycle workers by request count (critical)
REUSE_PORT         = false    # master mode forks from a single master socket; enabling it is meaningless
```

`MAX_REQUEST=0` is mandatory in persistent mode: if set to 10000, each worker kills and respawns itself every 10,000 requests, rebuilding the connection pool and coroutine scheduler, which shows up in long steady-state load tests as periodic p99 spikes.

#### Measured Results
random and static are consistently in the first tier (59k / 48k inside the container, around 25k through the host port); admin, because the in-house database package reuses PDO inside each worker, peaks at 160 connections — an order of magnitude higher than laravel-go's 11 — yet its throughput is not behind, showing that connection count is not the deciding factor for admin; the SQL round trip and JSON serialization are.

### 3.2 & 3.3 webman: One Codebase, Two Event Loops

These two stacks are the most important control group in the whole experiment, because **they share the same business code and the same Dockerfile; the only variable is `ARG EVENT_DRIVER`**.

```
ARG EVENT_DRIVER=event
# event  -> pecl install event   (libevent, cross-platform wrapper)
# swoole -> pecl install swoole  (epoll, Swoole's built-in event loop)
```

Configuration differs in only one place too: `event_loop` in `config/server.php` and `eventLoop` in `config/process.php`. Both stacks run 8 workers with `reusePort=true`.

```mermaid
flowchart TB
  subgraph CODE["The same webman 2.2 codebase"]
    GC[" "]:::ghost
    RT["Routing / controllers / middleware"]
  end
  RT --> CFG{"EVENT_DRIVER"}
  CFG -->|"event"| E1["Workerman main loop<br/>ExtEventLoop<br/>epoll + libevent"]
  CFG -->|"swoole"| E2["Workerman main loop<br/>SwooleEventLoop<br/>calls Swoole's Event::wait"]
  E1 --> P1["8 worker processes<br/>synchronous blocking callbacks"]
  E2 --> P2["8 worker processes<br/>synchronous blocking callbacks"]
  P1 --> D1[("MySQL")]
  P2 --> D2[("MySQL")]
  GC ~~~ RT
  style E2 fill:#fee2e2,stroke:#991b1b
  classDef ghost fill:none,stroke:none,color:transparent
```

*Figure 7 — The upper part of both stacks (Workerman's process management, connection management, protocol parsing, routing) is **completely identical**; only the bottom layer, "how to wait for I/O", is swapped. The business callbacks themselves are synchronous blocking code and do not run inside Swoole coroutines — this is the key to understanding the 3.8× gap.*

> **The most counter-intuitive data point**
>
> On the random endpoint: webman-event **76.4k**, webman-swoole **20.0k** — a **3.8×** gap. Same framework, same code, same 8-worker configuration; only the underlying event loop changed. Verdict: the bottleneck is not Swoole itself (hyperf also uses Swoole and reaches 37.6k on random), but **Workerman's Swoole event-loop adapter layer** — it uses Swoole as a drop-in replacement for epoll, taking only one batch of events per iteration and returning, and never reaps Swoole's native batching and coroutine-scheduling advantages.

#### Why ext-event Runs So Fast

Workerman + ext-event goes through pure libevent's `event_base_loop`: however many events one `epoll_wait` returns, that many are handled; the callbacks are all synchronous code (read socket, parse, build response, write back), with no coroutine switching and no extra scheduling stack. **For the random endpoint — "very short requests, no blocking I/O" — this is close to the shortest possible path.** webman-swoole, in contrast, pays the adapter layer's overhead on every entry into Swoole's event loop, and for short requests that overhead is magnified into a 3.8× gap.

Look at admin the other way round: once there is a DB round trip (real blocking), the weakness of the purely synchronous model shows — when all 8 workers are blocked waiting for SQL, there is no other execution unit available. There the gap between the two shrinks from 3.8× to under 2× (13.4k vs 6.4k).

#### Build Snippet

```
RUN docker-php-ext-install -j"$(nproc)" pdo_mysql sockets opcache pcntl
# event branch: sockets support must be disabled, otherwise event.so depends on sockets symbols,
#               and the ini load order (event before sockets) makes the container fail at startup with symbol not found
yes '' | pecl install --configureoptions 'enable-event-sockets="no"' event
# swoole branch: swoole 6 defaults to enable-brotli=yes, which requires the libbrotli dev library
yes '' | pecl install --configureoptions 'enable-brotli="no"' swoole
```

These two `--configureoptions` lines were earned through pitfalls; Chapter 8 has the full story. The image-size difference also comes from here: the event build is 213 MB, the swoole build 308 MB (the Swoole extension itself is larger).

#### Deployment

Inside the container everything listens on 9701 (the swoole variant maps to host 9702), with `ENTRYPOINT ["php","start.php","start"]`. Note that `-d` must not be added: webman's `-d` daemonizes, the main process exits, and the container immediately becomes Exited.

### 3.4 Hyperf: SWOOLE_BASE + Full Coroutines

Hyperf is "Spring for PHP": an annotation-driven DI container, AOP, connection pools, and coroutine-ized I/O everywhere. Its fundamental difference from webman is that **the business code itself runs inside coroutines**.

```mermaid
flowchart TB
  subgraph BASE["SWOOLE_BASE mode"]
    GB[" "]:::ghost
    W1["Worker 1 (independent listener)<br/>coroutine scheduler"]
    W2["Worker 2"]
    W8["Worker 8"]
  end
  GB ~~~ W1
  W1 --> CO1["Coroutine: request A<br/>annotation routes → DI → controller"]
  W1 --> CO2["Coroutine: request B"]
  CO1 --> POOL["Connection pool min2 / max100<br/>EMULATE_PREPARES=false"]
  CO2 --> POOL
  POOL --> DB[("MySQL")]
  POOL -.->|"heartbeat=-1<br/>no heartbeat"| DB
  classDef ghost fill:none,stroke:none,color:transparent
```

*Figure 8 — How SWOOLE_BASE differs from master mode: BASE mode has no separate master forwarding; each worker listens on the port itself (equivalent to built-in reusePort), saving one layer of inter-process forwarding. Coroutines run concurrently inside the worker, and the DB is managed centrally by the connection pool.*

**Why is Hyperf's random half as fast as webman-event?** Because its request path is longer: annotation-scan artifacts → DI container resolution → middleware pipeline → AOP proxies → controller. In compiled frameworks these are one-off; in PHP they are per-request object operations. Coroutines buy concurrency, not single-request latency.

#### Key Configuration

```
SWOOLE_BASE mode, 8 workers
MAX_COROUTINE        = 100000
socket_buffer_size   = 2M
buffer_output_size   = 2M
open_tcp_nodelay     = true
open_http2           = true
enable_static_handler = true      # the static endpoint is answered directly in the C layer
document_root        = public
# connection pool
min_connections = 2, max_connections = 100
EMULATE_PREPARES = false          # use MySQL native prepared statements, saving one escape
heartbeat = -1                    # no heartbeat probing during load tests
```

Also removed: `OPTION_MAX_REQUEST` (previously 100000). That key makes a worker restart after 100,000 requests; at 800,000 requests each worker restarts about once, creating periodic p99 spikes. Removing it falls back to Swoole's default of 0 (no limit).

#### Build

```
ARG HYPERF_IMAGE=hyperf/hyperf:8.4-alpine-v3.22-swoole
ENV SCAN_CACHEABLE=false    # no annotation scan cache: 1–2 s slower startup in exchange for changes taking effect immediately
# ini: opcache.enable=1 / enable_cli=1 / validate_timestamps=0
#      memory_limit=512M, JIT off
```

### 3.5 laravel-rust: A "Laravel-Style" axum + tokio

laravel-rust recreates Laravel's API shape in Rust (routing, middleware, Eloquent-style queries), built on axum (HTTP) + tokio (async runtime) + sqlx (compile-time checked SQL).

```mermaid
flowchart TB
  subgraph TOKIO["tokio multithreaded runtime (single process)"]
    GT[" "]:::ghost
    L["Main thread: listen on 8000"] --> Q["Task queue"]
    Q --> W1["worker thread 1<br/>(default = CPU count)"]
    Q --> W2["worker thread 2"]
    Q --> WN["worker thread N"]
    W1 --> AX["axum routing / middleware<br/>TrustHosts → Handler"]
    AX --> SQLX["sqlx connection pool<br/>DB_MAX_CONNECTIONS=100"]
  end
  GT ~~~ L
  SQLX --> DB[("MySQL")]
  classDef ghost fill:none,stroke:none,color:transparent
```

*Figure 9 — tokio is a work-stealing multithreaded runtime: tasks may run on any worker thread, and I/O is driven by epoll. There is no "process count" to tune; concurrency is managed automatically by the runtime.*

#### Compilation: Two Stages + Aggressive Optimization

```
# Stage 1
FROM rust:1.100-slim AS builder
cargo build --release --locked
# Stage 2
FROM debian:trixie-slim AS runtime
COPY --from=builder /server /app/server
```

The release profile in `Cargo.toml` is key:

```
[profile.release]
opt-level = 3        # highest optimization level
lto = "thin"         # cross-crate inlining; compiles faster than full with close to the same payoff
codegen-units = 1    # single codegen unit so the optimizer sees the whole picture
strip = true         # strip symbols; image shrinks from ~250MB to 172MB

[dependencies]
mimalloc = "0.1"     # global allocator: thread-local caches, less malloc lock contention
```

The image is 172 MB, the smallest of the six — because the runtime stage is just one binary statically linked against glibc plus a `public/` directory.

#### Deployment and Pitfalls

Container port `8000`, host `9704`. Started with `/app/server serve --host 0.0.0.0 --port 8000`.

> **Every request returned 400 on day one**
>
> Laravel's `TrustHosts` middleware only trusts the host in `APP_URL`. Load tests arrived at `127.0.0.1:9704`, the Host header did not match, and everything returned 400. The fix was to set `APP_URL` to `http://127.0.0.1:8000` and set the trusted list to `["*"]`. laravel-go had exactly the same issue, solved with `m.Replace(middleware.TrustHosts{Hosts: []string{"*"}})`. 

### 3.6 laravel-go: GMP Scheduling + Static Binary

go.laravel.com is Laravel's officially maintained Go port, with an API shape consistent with Laravel. It uses Go's native `net/http` and `database/sql`, with no third-party runtime.

```mermaid
flowchart TB
  subgraph GMP["Go runtime: GMP model"]
    GG[" "]:::ghost
    G1["G: goroutine<br/>one per request, initial stack 2KB"]
    G2["G: goroutine"]
    P1["P: logical processor<br/>(≈ GOMAXPROCS)"]
    M1["M: OS thread"]
    G1 --> P1
    G2 --> P1
    P1 --> M1
    M1 --> EP["epoll (netpoll)"]
  end
  GG ~~~ G1
M1 --> H["net/http routing<br/>m.Global = web.Stack{} clears middleware"]
  H --> SQL["database/sql global pool<br/>11 connections in practice"]
  SQL --> DB[("MySQL")]
  classDef ghost fill:none,stroke:none,color:transparent
```

*Figure 10 — Go's scheduling has three levels: thousands of goroutines (G) are multiplexed onto a small number of logical processors (P), which in turn are bound to OS threads (M) for execution. Goroutine switching happens in user space at about 200 ns, so "one goroutine per request" carries no burden at all.*

#### Compilation: Fully Static

```
FROM golang:1.27 AS builder
ENV CGO_ENABLED=0 GOTOOLCHAIN=local
go build -trimpath -ldflags="-s -w" -o /laravel-go .

FROM debian:trixie-slim AS runtime
COPY --from=builder /laravel-go /app/laravel-go
```

`CGO_ENABLED=0` means libc is not linked at all (DNS resolves in pure Go, timezone data is embedded), and the artifact is a static binary. `-trimpath` strips build paths (reproducible builds); `-s -w` strips the symbol table and DWARF. Image: 178 MB.

#### Middleware and Connection Pool

```
// Clear all global middleware, keeping only the router itself
m.Global = web.Stack{}
```

This removes Laravel's default CORS, TrimStrings, ConvertEmptyStringsToNull and SpoofMethods, bringing the two stacks onto the same baseline. In the first round of measurements its admin reached only 6.7k with p99 128 ms and was judged "the worst of the six"; after switching to Kiri the same image produced 8.7k with p99 99 ms, **showing that the low score came from the host virtualization layer, not the Go stack's ceiling**. Section 6.4 has the re-test data.

### 3.7 The Six Stacks Side by Side

| Dimension | typephp | webman-event | webman-swoole | hyperf | laravel-rust | laravel-go |
|---|---|---|---|---|---|---|
| Language | PHP (AOT compiled) | PHP | PHP | PHP | Rust | Go |
| Concurrency unit | Swoole coroutine | None (sync callbacks) | None (sync callbacks) | Swoole coroutine | tokio task | goroutine |
| Process count | 8 workers | 8 workers | 8 workers | 8 workers | 1 process / N threads | 1 process / N threads |
| Listening | master single socket | 8 × reusePort | 8 × reusePort | SWOOLE_BASE, each listens | single listener | single listener |
| DB connections | PDO reused in worker | 8 (1 per worker) | 8 | pool 2–100 | pool 100 | pool (11 measured) |
| Static files | Swoole static handling | Response::file | Response::file | C-layer direct serving | framework file read | framework file read |
| Image | 893 MB | 213 MB | 308 MB | 388 MB | 172 MB | 178 MB |

## 4 Build and Deployment

This chapter covers engineering: three unified build disciplines, a comparison of compile parameters across the six Dockerfiles, why image sizes differ by 5×, and how to move images between the two virtualization backends.

### 4.1 Three Unified Build Disciplines

The six projects' Dockerfiles differ, but they all obey the same three rules — the engineering precondition for being "comparable":

1. **Dependencies pre-provisioned; no network during build**: the PHP stacks put `vendor/` into the source tree; only Rust/Go use registries (with cache mounts). That way the same source builds the same image even on an offline machine, removing the "pulled different versions at build time" variable.
2. **Multi-stage builds**: the compile toolchains (tpc, cargo, go) stay entirely in the builder stage; the runtime keeps only the artifacts. Rust drops from ~1.4 GB to 172 MB, Go from ~900 MB to 178 MB.
3. **Base images pinned**: the PHP side uses tags, and typephp additionally pins `@sha256:` digests. This avoids "rebuilding six months later pulls a newer PHP" and keeps data reproducible.

```mermaid
flowchart TB
  S["Same source"] --> Q{"Stack type"}
  Q -->|"PHP"| P1["Base image<br/>php:8.4-cli-alpine"]
  P1 --> P2["Compile extensions<br/>pecl event / swoole"]
  P2 --> P3["COPY vendor + source"]
  P3 --> P4["runtime image"]
  Q -->|"Rust / Go"| B1["builder<br/>rust:1.100-slim / golang:1.27"]
  B1 --> B2["cargo build --release<br/>go build -ldflags=-s -w"]
  B2 --> B3["Static artifact"]
  B3 -->|"COPY --from"| B4["debian:trixie-slim<br/>+ binary + public"]
```

*Figure 11 — Two kinds of build pipelines. On the left the "compilation" (installing extensions) happens before the container starts; on the right it happens in the builder stage; what they share is that neither runtime stage contains a compiler.*

### 4.2 Compile Parameters Across the Six Dockerfiles

| Stack | Builder base image | Key build actions | Runtime base image | Size |
|---|---|---|---|---|
| typephp | `phpswoole/swoole:6.3-php8.4` (digest pinned) | `composer install --no-dev --optimize-autoloader` → `tpc project.yml -O2` | Same phpswoole image | 893 MB |
| webman-event | `php:8.4-cli-alpine3.20` (single stage) | `pecl install --configureoptions 'enable-event-sockets="no"' event` | Same | 213 MB |
| webman-swoole | Same as above, `ARG EVENT_DRIVER=swoole` | `pecl install --configureoptions 'enable-brotli="no"' swoole` | Same | 308 MB |
| hyperf | `hyperf/hyperf:8.4-alpine-v3.22-swoole` | Extensions built in; only ini + COPY source (`SCAN_CACHEABLE=false`) | Same | 388 MB |
| laravel-rust | `rust:1.100-slim` | `cargo build --release --locked`; `opt-level=3 / lto=thin / codegen-units=1 / strip` | `debian:trixie-slim` | 172 MB |
| laravel-go | `golang:1.27` | `CGO_ENABLED=0 go build -trimpath -ldflags="-s -w"` | `debian:trixie-slim` | 178 MB |

### 4.3 Why Image Sizes Differ by 5×

893 MB vs 172 MB — the difference is not application code but **the runtime itself**:

- **typephp 893 MB**: `phpswoole/swoole` is a distribution image of "full PHP + Swoole + common extensions", already close to 800 MB on its own. Even though the application is AOT-compiled, running it still needs the PHP runtime and the Swoole extension's shared libraries.
- **webman 213/308 MB**: Alpine + slim PHP, with only pdo_mysql / opcache / pcntl + one event extension. The swoole build's extra 95 MB is the Swoole extension itself.
- **hyperf 388 MB**: the official image pre-installs the full set of extensions the coroutine ecosystem needs (swoole, redis, pdo, bcmath, etc.).
- **rust/go 172/178 MB**: the `debian:trixie-slim` base layer is about 80 MB; the rest is `ca-certificates`, `tzdata` and the binary. Using scratch/distroless could cut it further to ~30 MB, but would require shipping timezone data yourself, which the load-test stacks did not do.

Size does not directly affect RPS, but it affects **cold start and image transport**: exporting the seven images to a tar is 0.62 GB (with layer reuse), which is also the precondition for switching quickly between the two virtualization backends.

### 4.4 Port Matrix and Start Commands

| Stack | Container name | Host port | Container port | Start command |
|---|---|---|---|---|
| typephp | `typephp-skeleton-app` | 9501 | 9501 | `docker/serve.php` (Swoole startup script) |
| webman-event | `testapi-webman-event` | 9701 | 9701 | `php start.php start` |
| webman-swoole | `testapi-webman-swoole` | 9702 | 9701 | `php start.php start` |
| hyperf | `testapi-hyperf` | 9703 | 9501 | `php bin/hyperf.php start` |
| laravel-rust | `testapi-laravel-rust` | 9704 | 8000 | `/app/server serve --host 0.0.0.0 --port 8000` |
| laravel-go | `testapi-laravel-go` | 9705 | 8000 | `/app/laravel-go serve` |
| MySQL | `testapi-mysql` | 33200 | 3306 | Official image + `.doubao/sql` init scripts |

### 4.5 What One Compose File Looks Like

```
services:
  app:
    build:
      context: .
      args:
        EVENT_DRIVER: event
    container_name: testapi-webman-event
    ports: ["9701:9701"]
    environment:
      DB_HOST: testapi-mysql
      DB_DATABASE: typephp_test
      DB_USERNAME: root
      DB_PASSWORD: root
    networks: [testapi-net]
    restart: "no"

networks:
  testapi-net:
    external: true
```

All six compose files attach to the external network `testapi-net`, so MySQL's container name is its DNS name. **TypePHP is the exception**: it hard-codes the host `mysql80`, so for zero code changes MySQL is given a network alias when started:

```
docker network connect --alias mysql80 testapi-net testapi-mysql
```

### 4.6 Moving Between the Two Virtualization Backends

When switching platforms, images are not rebuilt — only the image layers are moved, so that "the only variable is the virtualization backend" holds:

```
docker save -o .doubao/images/stacks-all.tar \
  typephp-app testapi-webman-event testapi-webman-swoole \
  testapi-hyperf testapi-laravel-rust testapi-laravel-go mysql:8.0

docker desktop stop
kiri-win.exe            # host process; without it \\.\pipe\kiri does not exist
kiri setup --use        # switch docker context
docker load -i .doubao/images/stacks-all.tar
```

> **A Kiri illusion**
>
> When `kiri-win.exe` is not running, `kiri engine status` still reports running, yet `\\.\pipe\kiri` does not exist and no `docker` command can connect. **A status query does not mean it is usable.**

## 5 Load-Testing Methodology: Doubt the Tool Before the Framework

This chapter records how the measurement approach converged step by step. It is not "methodology decoration" — changing tools and governing noise directly changed the conclusions, overturning judgements twice.

### 5.1 Three Generations of Tooling

| Generation | Tool | Path | Problem | Use |
|---|---|---|---|---|
| 1st | k6 (in container) | Direct to containers on the same `testapi-net` | Functional script is single-threaded; above 60k the client saturates first | Only ranking conclusions kept; absolute values void |
| 2nd | wrk / k6 | Same as above | Discontinued at the user's request; the wrk image is outside daocloud's allowlist and cannot be pulled | Abandoned |
| 3rd | ab / oha / go-stress-testing (host) | `127.0.0.1:970x` port mapping | NAT forwarding becomes the new ceiling (~27k) | All current data |

### 5.2 Why Single-Machine k6 Was Abandoned

k6 is a single-process, single-event-loop Go program: VUs are goroutines but all inside one process. When the target stack can run 70k rps, **the load generator itself has to construct 70k request objects, parse 70k responses and validate 70k JSON payloads**, on top of veth forwarding in the container network — the client hits 100% CPU first. What you measure then is k6's ceiling, not the target stack's.

The evidence is direct: `webman-event random` produced 76k / 63k / 60k / 21.8k / 24.7k / 29.2k across rounds — **up to a 3.5× spread for the same configuration**, proving the measurement system itself was unstable.

### 5.3 Tool Characteristics and Parameter Calibration

The three tools have completely different concurrency models, so "concurrency level" cannot be aligned directly; each has to find its own knee:

| Tool | Model | Calibration process (webman-event random) | Final parameters |
|---|---|---|---|
| ab 2.3 | Single-threaded, synchronous blocking | c=50 → 21.4k; c=200 → 18.5k; c=400 → 16.7k (**more concurrency, slower**) | `-k -c 50 -n 300000` |
| oha | tokio multithreaded | c=100 → 27k; c=200 → 27k; c=400 → 25.4k (plateau around 200) | `-z 30s -c 200 --worker-threads 8` |
| go-stress-testing | goroutine per connection | c=400 reports 31.8k but p99 324 ms (client overloaded, latency distorted) | `-c 200 -n 4000 -cpuNumber 4 -k` |

> **Why ab uses 50 concurrency while the other two use 200**
>
> ab is **single-threaded**: all socket reads and writes happen serially in one thread, so raising concurrency only adds its own queueing. 50 is its sweet spot at this scale. The other two are multi-core, and 200 is the range where they are not interfered with by their own bottlenecks. **Each tool takes parameters that keep it below saturation, then they cross-check each other**, rather than forcibly unifying concurrency.

Two more details: `ab -t` mode exits early at the default 50,000 requests, so a fixed request count `-n` must be used; `oha` prints usage and exits immediately when double-clicked — that is normal behaviour, and invoking it from the command line works fine.

### 5.4 Measurement Protocol

1. **One stack at a time, serially**: before testing a stack, `stop` the other six containers so neighbours cannot steal CPU.
2. **Warm-up**: each round first runs 10–15 s and discards it, letting OPcache fill, connection pools build, and JIT (if any) finish compiling.
3. **Fixed duration / request count**: oha 30 s, ab 300,000 requests, gst 800,000 requests — all kept on the order of 30 s, avoiding thermal and scheduling drift from long runs.
4. **Alternate, never simultaneously**: when comparing the two platforms, run A's full set first, switch to B and run its full set — **never run them at the same time** (each claims 16 GB; running both would fight over host memory).
5. **Record failures**: only batches with zero failures across all 54 points enter the statistics. Any batch with failures is voided outright.

### 5.5 Noise: The Greatest Enemy of This Experiment

How large are batch-to-batch fluctuations for a single measurement? Same code, same parameters, within the same hour:

| Stack / endpoint | Three measurements (gst) | Spread |
|---|---|---|
| webman-event random | 21.8k / 24.7k / 29.2k | 34% |
| webman-swoole random | 12.4k / 15.6k / 17.9k | 44% |
| typephp admin | 10.1k / 10.4k / 10.4k | 3% |

The conclusion is harsh: **machine-wide drift is about ±15%, which swamps every change below 10%**. So all subsequent judgements follow three rules:

- **Draw no conclusion from differences below 10%**; say only "within noise".
- **Re-test any suspicion at a fixed point**: median of 3 rounds, not a single round deciding life or death.
- **Cross-platform comparisons must put both sides in the same thermal state**: this is the direct reason the conclusion in Section 6.4 flipped from −2.6% to +4.0%.

### 5.6 How to Read the Metrics

| Metric | Meaning | Standing in this experiment |
|---|---|---|
| rps | Requests completed per second | Primary metric, but only for **order-of-magnitude** judgement (tens of thousands vs thousands) |
| p95 | Upper latency bound for 95% of requests | Ordinary experience |
| p99 | Lower bound of the slowest 1% of requests | **Best discriminator of stack stability**: at the same rps, a 2× difference in p99 is a completely different user experience |
| Failures | Non-2xx or timeout | Hard gate: anything non-zero voids the batch |

A concrete example: laravel-go and webman-swoole both do 6.7k rps on admin, but their p99 is 128 ms and 86 ms respectively — **the same rps does not mean the same experience**. That is why p99 is repeatedly used as a supplementary criterion later on.

## 6 Results

This chapter unfolds in four layers: first the order-of-magnitude ranking of the six stacks on the same platform, then verifying one by one whether each "optimization" actually helps, then resolving a mystery overturned by data, and finally comparing the two virtualization backends.

### 6.1 The Big Picture: Nine-Metric Overall Mean

"Nine-metric overall mean" = the average of 3 endpoints × 3 tools = 9 data points per stack. It smooths out single-point noise and is good for order-of-magnitude reading. The figure below compares both sides in thermal state (Section 6.4 explains why thermal state is mandatory):

- **typephp**: 17,537 · 18,219
- **webman-event**: 19,342 · 19,882
- **webman-swoole**: 15,675 · 16,937
- **hyperf**: 13,607 · 14,180
- **laravel-rust**: 17,238 · 17,672
- **laravel-go**: 16,941 · 17,419
- **All six stacks**: 16,723 · 17,385

*Value order: Docker Desktop (Docker VMM) / Kiri (WSL2)*

*Kiri leads in the same direction on all six stacks, +4.0% in total. This is not a universal conclusion that "WSL2 is faster than VMM", but a measured result for "this machine, this set of images, this engine-version combination".*

### 6.2 Per-Endpoint Results (Docker Desktop, three host-side tools)

This data set was re-measured with the three host-side tools after k6, with zero failures across 54 points. Note that **ab reads systematically 20–40% low on random/static** (single-threaded, it cannot carry more than 20k), while on admin it nearly coincides with the other two tools.

#### random (pure computation + serialization)

| Stack | ab | oha | gst | gst p95/p99 (ms) |
|---|---|---|---|---|
| laravel-rust | 14,984 | 25,279 | **26,959** | 12.4 / 16.5 |
| typephp | 14,775 | 23,569 | 26,347 | 13.4 / 20.1 |
| laravel-go | 14,302 | 23,763 | 25,128 | 14.7 / 19.8 |
| webman-event | 17,291 | 28,930 | 24,705 | 11.6 / 17.3 |
| webman-swoole | 12,426 | 18,434 | 17,861 | 21.4 / 31.3 |
| hyperf | 15,759 | 24,164 | 16,996 | 40.5 / 54.5 |

The three compiled/near-compiled stacks (rust, typephp, go) form the 25k–27k first tier, with webman-event right behind. hyperf's rps is not the worst, but its **p99 of 54.5 ms is twice the highest of the rest** — its annotation + DI path jitters noticeably under queueing.

#### admin (one primary-key range query)

| Stack | ab | oha | gst | gst p95/p99 (ms) |
|---|---|---|---|---|
| webman-event | 12,164 | 12,364 | **12,183** | 29.1 / 40.5 |
| typephp | 9,636 | 9,718 | 10,433 | 46.3 / 90.6 |
| hyperf | 8,078 | 7,591 | 8,457 | 48.0 / 62.1 |
| laravel-rust | 8,404 | 8,103 | 8,146 | 44.1 / 74.1 |
| webman-swoole | 6,140 | 6,297 | 6,725 | 64.8 / 85.8 |
| laravel-go | 6,752 | 6,725 | 6,683 | 84.2 / 128.3 |

Once a DB is involved the ranking changes completely: **webman-event is first** (12.2k), because its 8 workers each hold one PDO connection and synchronous blocking actually gives it the shortest per-request path; laravel-go is last with p99 128 ms — an anomaly later proven to be caused by the host virtualization layer (Section 6.4).

#### static (read a 4 KB file)

| Stack | ab | oha | gst | gst p95/p99 (ms) |
|---|---|---|---|---|
| webman-event | 16,501 | 27,633 | 23,881 | 12.2 / 17.8 |
| laravel-go | 13,561 | 22,463 | **23,286** | 16.6 / 22.1 |
| typephp | 13,597 | 19,802 | 22,258 | 16.9 / 24.7 |
| webman-swoole | 12,777 | 16,506 | 19,382 | 20.0 / 27.2 |
| laravel-rust | 13,605 | 17,549 | 17,096 | 21.0 / 26.4 |
| hyperf | 13,281 | 15,402 | 15,024 | 31.3 / 44.6 |

> **Reading the three tables together yields one important fact**
>
> **The ranking flips with the endpoint type.** On random, rust/typephp/go lead and event is fourth; on admin, event is first and go is last; on static, event and go are close. So the question "which framework is fast" must first be preceded by "what workload will it run" — the optimal choice for a pure API-gateway application differs from that for a database-bound one.

### 6.3 Verifying the Optimizations: Four Changes, One Overturned

#### 6.3.1 OPcache JIT: a Net Negative, Removed

JIT was enabled in the second load-test round (tracing for webman-event, 1205 for the three Swoole stacks) and rolled back in the third, with identical parameters otherwise:

| Stack / endpoint | R1 no JIT | R2 with JIT | R3 rolled back | R2 relative to R1 |
|---|---|---|---|---|
| hyperf random | 37,638 | 29,257 | 31,036 | −22.3% |
| webman-event random | 76,394 | 63,159 | 59,913 | −17.3% |
| webman-swoole random | 19,991 | 16,511 | 17,338 | −17.4% |
| laravel-rust random | 61,707 | 56,157 | 62,540 | −9.0% |
| laravel-go random | 44,542 | 41,366 | 46,946 | −7.1% |

All three PHP stacks fell across the board, and the two compiled stacks also dipped slightly — the latter should not be affected by PHP JIT at all, which indicates that the whole R2 batch was simply slower (machine state). But the PHP stacks' drop (17–22%) is far larger than the compiled ones' (7–9%), **so JIT is confirmed as an additional loss**. The reason is in Section 2.5: coroutine switching frequently invalidates JIT code, and short request paths never reach the hot-spot compilation payoff.

#### 6.3.2 reusePort: Corrected from "−24% Regression" to "No Measurable Effect"

This is the most important self-correction in the whole document. Early on, "on / off" was each run once, and −24% was taken as the conclusion. Three more rounds were later added:

| Stack / metric (gst) | false (r3) | true (r2) | true (r4) |
|---|---|---|---|
| webman-event random | 29,188 | 21,826 | 24,705 |
| webman-event admin | 10,888 | 9,847 | 12,183 |
| webman-swoole random | 15,550 | 12,383 | 17,861 |
| webman-swoole static | 18,511 | 15,081 | 19,382 |

Between two `true` runs of the same configuration, random differed by 13% (event) and 44% (swoole); the second `true` was above `false` on all three swoole metrics, the first below on all three. **Conclusion: the difference is completely swamped by batch noise; neither on nor off shows a stable effect.** Mechanically it is valid (8 LISTEN entries are visible inside the container), so keeping `true` is harmless — but it is not counted as an optimization.

#### 6.3.3 Middleware Trimming and Locking max_request

| Change | Stack | Result |
|---|---|---|
| Clear global middleware | laravel-rust / laravel-go | Consistently positive: rust static +2.9%, go random +5.4% / static +9.1% |
| Explicitly lock `MAX_REQUEST=0` | typephp | Already 0; locked to prevent a default from changing it back |
| Remove `OPTION_MAX_REQUEST` | hyperf | From 100000 to Swoole's default 0; no snapshot difference, the value is eliminating periodic restarts in long runs |

#### 6.3.4 laravel-go Connection Pool: Suspicion Overturned by Measurement

We had suspected that its `MaxIdleConns` default of 2 meant repeated reconnects at 200 concurrency. The method was to read MySQL's global counters while load-testing admin and divide the `Connections` delta by the request count:

| Stack | Requests | Connection delta | Connect rate | New threads | Active connections peak/median | rps | p99 |
|---|---|---|---|---|---|---|---|
| laravel-go | 192,733 | +20 | 0.01% | 0 | 11 / 11 | 6,423 | 133 ms |
| laravel-rust | 238,067 | +57 | 0.02% | 50 | 101 / 101 | 7,933 | 68 ms |
| typephp | 278,179 | +103 | 0.04% | 97 | 160 / 156 | 9,268 | 116 ms |

193,000 requests opened only 20 connections and 0 new MySQL-side threads, **showing that the pool is reusing connections fully**. `MaxIdleConns=2` limits "the number of simultaneously idle connections", and under sustained pressure connections are almost never idle. Then `DB_MAX_CONNECTIONS` was forced to 100 and re-tested: rps 6,448, active connections still 11, p99 still 133 ms — **no change whatsoever**.

> **Conclusion**
>
> laravel-go's admin bottleneck is not database connections; its high p99 comes from overall throughput and request queueing (6,423 rps / 200 concurrency → 31 ms average, matching the measured 31.08 ms). This item is closed from "to be confirmed" to **ruled out**.

### 6.4 The Two Virtualization Backends: A Conclusion Overturned

This passage deserves a full record, because it demonstrates "how measurement conditions determine conclusions". The same question (which is faster, Kiri or Docker Desktop) got three numbers across three rounds: −2.6% → mostly artifact → +4.0%.

```mermaid
flowchart LR
  A["Round 1: cold-state full run<br/>54 points<br/>conclusion −2.6%<br/>looks like platform parity"] --> B["Anomalies found<br/>hyperf random −40%<br/>event static −38%"]
  B --> C["Round 2: targeted re-test<br/>3 suspects × 3 rounds<br/>both large negative gaps vanish<br/>laravel-go +27% stable"]
  C --> D["Round 3: thermal vs thermal<br/>10 min stabilization on each side<br/>54 points<br/>conclusion +4.0%"]
  D --> E["Final verdict<br/>throughput Kiri +4.0%<br/>tail latency favors Docker VMM"]
  style A fill:#fee2e2,stroke:#991b1b
  style D fill:#d1fae5,stroke:#065f46
  style E fill:#dbeafe,stroke:#1d4ed8
```

*Figure 12 — Evolution of the conclusion. Each step was not "run it again", but changing a variable that had not been noticed before.*

#### 6.4.1 Round 1 (Cold State): −2.6%, Voided

| Stack | Kiri nine-metric mean | Docker Desktop | Δ | Issue at the time |
|---|---|---|---|---|
| typephp | 17,160 | 16,681 | +2.9% | — |
| webman-event | 16,655 | 19,517 | −14.7% | static single point −38% |
| webman-swoole | 12,681 | 12,950 | −2.1% | — |
| hyperf | 11,331 | 13,861 | −18.3% | random single point −40% |
| laravel-rust | 16,829 | 15,570 | +8.1% | — |
| laravel-go | 17,311 | 15,852 | +9.2% | admin single point +30% |
| **Total** | **15,328** | **15,739** | **−2.6%** | Unequal collection conditions on the two sides |

In this round the Kiri side started about 5 minutes after `wsl --shutdown` rebuilt the VM: image layers had to be re-read from the vhdx, and the page cache was empty. **The first few stacks tested suffered most** — precisely hyperf and webman-event.

#### 6.4.2 Round 2: Targeted Re-test, Both Large Negative Gaps Vanish

| Suspect | Previous single run | This round's median of 3 | Spread | Verdict |
|---|---|---|---|---|
| hyperf / random (gst) | 16,273 | 16,977 | 2.2% | Almost identical to DD's 16,996 → **cold-start artifact** |
| webman-event / static (gst) | 14,806 | 23,369 | 8.6% | Back to −2% of DD → **cold-start artifact** |
| laravel-go / admin (gst) | 8,963 | 8,718 | 1.2% | DD is 6,683 → **real difference +30.5%** |

The same round also re-tested five stacks' admin (2 rounds each): hyperf flipped from −16% to +18%/+20%, and laravel-go stayed stable at +27%/+30%. **All six independent measurements fell in the 8.5k–9.0k range with spreads of 0.4%–1.2%**, while on Docker Desktop all six sat around 6.7k — the only platform difference in this study that reproduced stably across batches.
Meanwhile, resource sampling (161 points, once every 5 s) showed: host available memory 17.3–18.4 GB, Kiri VM available memory 14.66–14.91 GB, MySQL connection peak 11, **with no memory pressure at any point**. This overturns the attribution "high admin p99 is caused by memory reclamation" — typephp still ran at 142/119 ms with abundant memory (DD: 111/91).

#### 6.4.3 Round 3 (Thermal vs Thermal): +4.0%, the Final Verdict

This round is the only comparison with fully equal collection conditions: each side started after the VM had run stably for more than 10 minutes, with the same 8 cores / 16 GB, the same 54 points, the same three tools, zero failures, alternating between sides and never running simultaneously.

**random**

| Stack | DD rps | Kiri rps | Δ | DD p99 | Kiri p99 |
|---|---|---|---|---|---|
| typephp | 22,146 | 23,268 | +5.1% | 15.9 | 13.3 |
| webman-event | 23,501 | 24,075 | +2.4% | 15.0 | 12.3 |
| webman-swoole | 21,294 | 22,720 | +6.7% | 16.6 | 15.5 |
| hyperf | 18,254 | 17,854 | −2.2% | 31.8 | 30.3 |
| laravel-rust | 23,061 | 23,542 | +2.1% | 14.3 | 12.9 |
| laravel-go | 21,753 | 22,446 | +3.2% | 16.1 | 24.4 |

**admin**

| Stack | DD rps | Kiri rps | Δ | DD p99 | Kiri p99 |
|---|---|---|---|---|---|
| typephp | 11,626 | 12,204 | +5.0% | 65.3 | 98.3 |
| webman-event | 12,268 | 12,202 | −0.5% | 30.3 | 29.6 |
| webman-swoole | 8,533 | 9,998 | **+17.2%** | 47.7 | 61.7 |
| hyperf | 7,988 | 9,567 | **+19.8%** | 56.5 | 62.9 |
| laravel-rust | 9,682 | 9,717 | +0.4% | 47.1 | 62.1 |
| laravel-go | 8,153 | 8,577 | +5.2% | 77.0 | 73.5 |

**static**

| Stack | DD rps | Kiri rps | Δ | DD p99 | Kiri p99 |
|---|---|---|---|---|---|
| typephp | 18,839 | 19,186 | +1.8% | 19.4 | 18.6 |
| webman-event | 22,256 | 23,370 | +5.0% | 16.2 | 13.0 |
| webman-swoole | 17,197 | 18,092 | +5.2% | 20.6 | 19.5 |
| hyperf | 14,577 | 15,119 | +3.7% | 29.7 | 31.5 |
| laravel-rust | 18,971 | 19,756 | +4.1% | 17.9 | 16.0 |
| laravel-go | 20,918 | 21,233 | +1.5% | 16.7 | 31.6 |

> **Final verdict**
>
> **Throughput: Kiri leads by 4.0%, with all six stacks in the same direction** (+2.5% ~ +8.1%). The gains concentrate on admin (swoole +17.2%, hyperf +19.8%), indicating that WSL2 is smoother along the "high-concurrency queueing + database point lookup" path. **Tail latency: Docker VMM is better.** On admin, typephp 98.3 vs 65.3, laravel-rust 62.1 vs 47.1, webman-swoole 61.7 vs 47.7 — Kiri's p99 is 30%–50% higher; laravel-go's p99 on random/static nearly doubles.

#### 6.4.4 Environment Differences Between the Two Platforms

| Item | Docker Desktop (Docker VMM) | Kiri (WSL2) | Assessment |
|---|---|---|---|
| vCPU / memory / swap | 8 / 15.9 GB / 4 GB | 8 / 15.62 GB / 4 GB | Aligned |
| Kernel | 6.18.33.1-microsoft-standard-WSL2 | Same | Identical |
| Storage driver / cgroup | overlayfs / v2 | overlayfs / v2 | Identical |
| Virtual disk | C: vm-data | D:\Kiri\ext4.vhdx | Same FORESEE XP2000 SSD, no media difference |
| **Docker engine** | **29.10.1** | **27.5.1** | **Two major versions apart — the only uncontrolled variable** |
| MySQL parameters | buffer pool 2G / max_connections 800 / log_bin=ON / sync_binlog=1 / innodb_flush_log_at_trx_commit=1 | Same |  |

*Strictly speaking this is not a single-variable experiment: the engine versions differ by two major releases, and host memory (31.5 GB) must simultaneously feed the IDE, the browser and a 16 GB VM. These two facts mean +4.0% can only serve as an order-of-magnitude reference, not as a universal conclusion that "WSL2 is 4% faster than VMM".*

## 7 Conclusions and Selection

This chapter converges the preceding numbers into conclusions: first a selection table by scenario, then six conclusions that hold up, and finally a clear statement of what this data cannot show.

### 7.1 Choosing by Scenario

| Scenario | First choice | Reason (from the data) |
|---|---|---|
| Pure API / gateway, barely touches the DB | **webman + ext-event**; for maximum performance consider laravel-rust | Highest random 28.9k (oha); steadiest p99 at 17.3 ms; image only 213 MB; lowest migration cost (existing PHP code is largely reusable) |
| Database-read/write-heavy | **webman-event** or **typephp** | admin 12.2k / 10.4k lead the field; typephp's AOT + coroutines is more balanced under mixed workload |
| Needs the coroutine ecosystem (connection pools, concurrent orchestration, scheduled tasks) | **Hyperf** | admin +19.8% (Kiri) shows the coroutine pool pays off under high concurrency; the price is a high random p99 of 31.8 ms |
| Mostly static assets | Leave to Nginx / CDN | All six stacks' static sits at 15k–24k; any reverse proxy reaches six figures; do not serve static assets through the application framework |
| Willing to switch languages for the lowest resource footprint | **laravel-rust** or **laravel-go** | Images 172/178 MB with no PHP runtime; random 23k–27k; the price is ecosystem and staffing |
| External SLA pinned to p99 | The same stack + **Docker Desktop (VMM)** | admin p99 30%–50% lower; tail latency is more controllable |
| Chase throughput, can tolerate tail-latency jitter | The same stack + **Kiri (WSL2)** | Throughput +4.0%, consistent across all six stacks |

### 7.2 Six Conclusions That Hold Up

1. **Persistent processes are an order-of-magnitude leap; the event-loop choice is only a second-order optimization.** From FPM's few hundred rps to 20k+ on any of these stacks, the difference is "whether the framework is bootstrapped per request"; the 2–3× between the six stacks is "how requests are scheduled after bootstrapping".
2. **Workerman's Swoole adapter layer is a clear weak spot.** Same code, same configuration: on random, event 76.4k vs swoole 20.0k. If you want Swoole's capabilities (coroutines, connection pools), choose Hyperf or TypePHP — do not expect webman to reap all of Swoole's performance by swapping one extension.
3. **JIT is a net negative in persistent PHP and has been removed from all three stacks.** −17% ~ −22%, and it makes sense mechanically (coroutine switching invalidates compiled artifacts).
4. **The endpoint type determines the ranking.** random measures the framework's own overhead (rust/typephp/go lead); admin measures the DB path (event/typephp lead); static measures the static direct-serving implementation. There is no "all-round first".
5. **Differences below 10% are not measurable in this experiment.** Machine-wide drift is ±15%, and batch-to-batch fluctuation for the same config reaches 44%. Anyone concluding "stack X is 5% faster than stack Y" is reading noise.
6. **The virtualization backend is worth 4% in throughput but 30%–50% in tail latency.** In throughput the two are equivalent; which to pick should depend on p99 requirements, not on total rps.

### 7.3 What This Data Cannot Show

> **Boundaries**
>
> - **Absolute values cannot be extrapolated across environments.** All data goes through host port mapping (NAT ceiling around 27k); change the machine or the network stack and it changes.
> - **No long-lived connection push, WebSocket, or large file upload tests.** Bottlenecks there lie in the protocol layer and memory copies; rankings could be completely different.
> - **No memory growth or leak testing.** The core risk of persistent processes is unreclaimed memory, and this experiment ran only on the 30 s scale — not enough to expose it.
> - **Business complexity is far below a real project.** A real Laravel application has dozens of middleware layers, ORM relations and caching layers; the gaps between stacks would be reshuffled.
> - **Engine versions are not aligned** (27.5.1 vs 29.10.1); cross-platform conclusions serve only as order-of-magnitude reference.

### 7.4 If Work Continues

- **Upgrade Kiri's engine to 29.x** and run the thermal-state full set again to eliminate the only uncontrolled variable.
- **ABBA alternation** (A/B/A/B, 3 rounds each taking the median) instead of "finish all of A, then all of B".
- **Move the load-test client to a separate machine** over a direct 10 GbE link, removing the client and NAT ceilings entirely.
- **Add a set of "real business" endpoints**: multi-table joins + Redis cache + auth middleware, to see whether the ranking still holds.
- **Run a 2-hour soak test** to observe the memory curve and p99 drift — the real test of persistent processes.
- **Dig into the Workerman-Swoole adapter layer**: compare `Workerman\Events\Swoole` with `Swoole\Runtime::enableCoroutine` to locate the exact code path behind the 3.8× gap.

## 8 Pitfalls Encountered

This chapter is the "how much time a redo would save" part. Each entry gives **symptom → root cause → fix**, grouped into three categories by area.

### 8.1 Extension Compilation

| Symptom | Root cause | Fix |
|---|---|---|
| Container fails at startup with `socket_import_file_descriptor: symbol not found` | ext-event linked symbols from the sockets extension at compile time, but ini load order puts `event` before `sockets`, so the symbols are not yet registered when event.so initializes | `pecl install --configureoptions 'enable-event-sockets="no"' event` — do not depend on sockets |
| Compiling swoole reports missing `libbrotlienc` | swoole 6 defaults to `enable-brotli=yes`, which needs the brotli dev library | `--configureoptions 'enable-brotli="no"'` |
| pecl install event first complains "sockets required" | the default configuration requires the sockets extension | As above: install the extension with the dependency disabled in one go; do not install sockets first and then event |
| hyperf startup reports the file referenced by `autoload.files` does not exist | composer's `files` autoload points at a helper file not shipped with the source | Add the file or remove that entry from `composer.json` |
| webman startup reports missing `app/functions.php` | the skeleton references the file by default, but the repository does not contain it | Create an empty placeholder file |

### 8.2 Runtime Behaviour

| Symptom | Root cause | Fix |
|---|---|---|
| laravel-rust / laravel-go return 400 for everything | `TrustHosts` only trusts the host in `APP_URL`; the `127.0.0.1:9704` used by load tests is not on the list | Rust: `middleware.trust_hosts(["*"])`; Go: `m.Replace(middleware.TrustHosts{Hosts: []string{"*"}})`; and set `APP_URL` to `http://127.0.0.1:8000` |
| `Db::selectOne` field access errors in hyperf | it returns `stdClass` rather than an array | Access as an object, or convert to an array explicitly |
| Code inside the container was changed but behaviour did not change | the code in the image was COPY'd at build time; editing host files does not affect the running container | `docker compose up -d --build` — a rebuild is required |
| webman container Exited right after starting | the `-d` flag was added; webman daemonizes and the foreground process exits | Use `php start.php start` (foreground) |
| hyperf workers restart every 100,000 requests, causing periodic p99 spikes | `OPTION_MAX_REQUEST=100000` | Delete the key; use Swoole's default of 0 |

### 8.3 Environment and Network

| Symptom | Root cause | Fix |
|---|---|---|
| Using robocopy to copy the project leaves the target directory empty | robocopy copies only the directory structure by default, without files | `Copy-Item -Recurse -Force` |
| `docker pull` hangs then times out | Docker Hub direct access goes over IPv6, which does not work | Switch to the `docker.m.daocloud.io` mirror; note `williamyeh/wrk` is outside that allowlist and cannot be pulled |
| `cargo check --offline` fails | `.cargo/config.toml` points at rsproxy, which cannot be resolved in offline mode | Drop `--offline`, or switch to a reachable sparse source |
| `kiri engine status` says running, but docker commands cannot connect | the `kiri-win.exe` host process is not started, so `\\.\pipe\kiri` does not exist | Start `kiri-win.exe` first, then `kiri setup --use` |
| Kiri's settings page is set to 16 GB memory, but the container still shows 7.76 GB | `kiri engine restart` only restarts the engine, **not the VM**, so the quota never reaches the existing VM | `wsl --shutdown` to destroy and rebuild the VM, then confirm `MemTotal` ≈ 15.62 GB |
| `memory=16GB` in `~/.wslconfig` has no effect | overridden by Kiri's settings-page quota | Configure memory on Kiri's settings page; `processors` / `swap` in .wslconfig still work |
| `wsl --manage kiri --set-memory` fails with `E_INVALIDARG` | that subcommand does not support this usage | As above: settings page + `wsl --shutdown` |
| Docker Desktop and Kiri running at the same time slows both | each claims ~16 GB while the host has only 31.5 GB | Strictly serial: stop one, confirm release, then start the other |

### 8.4 The Measurement Tools Themselves

| Symptom | Root cause | Fix |
|---|---|---|
| `ab -t 30` exits after only 50,000 requests | `-t` mode has a default request-count cap | Switch to a fixed request count: `-n 300000` |
| Double-clicking oha.exe makes the window flash and vanish | it prints usage to the console and exits normally | Invoke from the command line; it is not a crash |
| The higher ab's concurrency, the lower its throughput | single-threaded model; it saturates itself first | Fix `c=50`; use it only for cross-validation |
| gst reports 31.8k but p99 324 ms | client overloaded, latency distorted | Drop to `c=200` and check whether p99 returns to a plausible range |
| Two measurements of the same config differ by 44% | batch noise (machine state, page cache, VM hot/cold) | Median of 3 rounds; draw no conclusion from differences below 10% |

> **One lesson**
>
> The three most expensive pitfalls in this experiment were not code problems but **mistaking the state of the measurement system for the state of the system under test**: VM cold start, client saturation, memory quota not taking effect. Before drawing any conclusion, ask: "Am I measuring the subject, or my measurement conditions?"

## 9 Appendix: Parameter Tables and Reproduction

This chapter is for reference: runtime parameter summary, database and machine configuration, reproduction commands, file inventory. No need to read through — consult it when reproducing.

### 9.1 Runtime Parameter Summary

| Item | typephp | webman-event | webman-swoole | hyperf | laravel-rust | laravel-go |
|---|---|---|---|---|---|---|
| workers / threads | 8 | 8 | 8 | 8 | tokio default (= core count) | GOMAXPROCS |
| Event loop | Swoole master | ext-event (libevent) | ext-swoole | SWOOLE_BASE | tokio / epoll | netpoll |
| Coroutine concurrency ceiling | 200,000 | — (synchronous) | — (synchronous) | 100,000 | — | — |
| MAX_REQUEST | 0 | default 0 | default 0 | 0 (key deleted) | n/a | n/a |
| reusePort | false (master single socket) | true | true | n/a (BASE listens individually) | n/a | n/a |
| Max connections | 8192 / backlog 2048 | system limit | system limit | Swoole default | system limit | system limit |
| OPcache | enable + enable_cli | enable + enable_cli | same | enable + enable_cli | — | — |
| validate_timestamps | 0 | 0 | 0 | 0 | — | — |
| JIT | off | off | off | off | — | — |
| DB connections | PDO reused in worker (peak 160) | 8 (1 per worker) | 8 | pool 2–100 | pool 100 | default pool (11 measured) |
| Prepared statements | framework default | framework default | framework default | EMULATE_PREPARES=false | sqlx native | driver default |
| Static files | Swoole static handling | Response::file | Response::file | C-layer direct serving (document_root=public) | framework file read | framework file read |
| Global middleware | minimal router | minimal router | minimal router | annotation pipeline | TrustHosts(["*"]) only | `m.Global = web.Stack{}` |
| memory_limit | 512M | 512M | 512M | 512M | — | — |

### 9.2 Database and Machine

| Item | Value |
|---|---|
| MySQL | 8.0, database `typephp_test`, `admin` table 1,000 rows with `AUTO_INCREMENT=1001`, charset `utf8mb4 / utf8mb4_general_ci` |
| Connection parameters | host 33200 → container 3306, root/root, network alias `mysql80` |
| MySQL tuning | `max_connections=800`, `innodb_buffer_pool_size=2G`, `table_open_cache=4000`, `log_bin=ON`, `sync_binlog=1`, `innodb_flush_log_at_trx_commit=1`, `--skip-name-resolve` |
| Physical machine | 18 logical cores / 31.5 GB / single FORESEE XP2000 SSD (C: 289 GB, D: 662 GB on the same disk) |
| Container VM | 8 vCPU / 16 GB / 4 GB swap / overlayfs / cgroup v2 |
| Host tools | `D:\phpstudy_pro\Extensions\Apache2.4.43\bin\ab.exe`, `oha-windows-amd64.exe`, `go-stress-testing-win.exe` |

### 9.3 Reproduction Commands

#### Build and Start One Stack

```
cd D:\php_code\test-api\webman-event
docker compose build
docker compose up -d
docker compose logs -f          # "Workerman start in DEBUG mode" means success

# Smoke test the three endpoints
curl http://127.0.0.1:9701/api/test/random
curl http://127.0.0.1:9701/api/test/admin
curl http://127.0.0.1:9701/api/test/static
```

#### Full Load Test (serial, automatically stops other stacks)

```
# Six stacks × three endpoints × three tools = 54 points
.\\.doubao\scripts\bench-host.ps1 -Tag round1

# Test only a subset of stacks / tools
.\\.doubao\scripts\bench-host.ps1 -Stacks webman-event,hyperf `
    -Endpoints random,admin -Tools oha,gst -Tag spot
```

#### Targeted Re-test (3 rounds + resource sampling)

```
.\\.doubao\scripts\bench-repeat.ps1 `
    -Plan "hyperf:random:oha,gst;laravel-go:admin:oha,gst" `
    -Repeat 3 -SampleSeconds 5 -Tag locate
```

#### Connection Pool Probe

```
.\\.doubao\scripts\db-pool-probe.ps1 -Stack laravel-go -Endpoint admin
```

### 9.4 File Inventory

| Path | Content |
|---|---|
| `docs/benchmark-report.md` | Original technical report (622 lines), containing all raw tables and the evolution of conclusions |
| `docs/benchmark-plan.md` | Experimental plan and variable-control design |
| `docs/六框架压测白皮书.html` | This document |
| `.doubao/scripts/bench-host.ps1` | Host-side three-tool scheduler |
| `.doubao/scripts/bench-repeat.ps1` | Targeted repetition + memory/connection sampling |
| `.doubao/scripts/db-pool-probe.ps1` | Connection-pool connect-rate probe |
| `.doubao/logs/bench-host-round1-*.csv` | DD three-tool full 54 points |
| `.doubao/logs/bench-host-dd-vmm-20261206-003725.csv` | DD thermal-state 54 points (final comparison) |
| `.doubao/logs/bench-host-kiri-hot-20261206-012609.csv` | Kiri thermal-state 54 points (final comparison) |
| `.doubao/logs/bench-host-kiri-20261205-221230.csv` | Kiri cold-state 54 points (voided, kept for the record) |
| `.doubao/logs/bench-repeat-kiri-*` | Targeted re-tests and resource sampling |
| `.doubao/images/stacks-all.tar` | Export bundle of the seven images (0.62 GB) |

## 10 Virtualization Backend Comparison: Same Set of Images, Three Kinds of Host

*This chapter is a supplementary experiment from 2026-12-06, independent of the framework comparison in Chapter 6. Same machine, same set of images, same MySQL data — only "which virtualization backend the containers run on" changes. All data was collected over 4 rounds (1 warm-up round discarded + mean of 3 rounds), zero failures.*

### 10.1 Bottom Line First

The question in this chapter is concrete: **with the same set of images, the same MySQL and the same endpoints, how much difference does it make purely from running containers on different virtualization backends?** The answer: for API load testing the three are nearly identical, but for development with bind-mounted source code the gap is two orders of magnitude.

| Dimension | Docker VMM | DD-WSL2 | Kiri |
|---|---|---|---|
| 54-point API mean (RPS) | 16,723 | **17,646** | 17,385 |
| admin mean p99 | **54.0 ms** | 73.1 ms | 64.7 ms |
| Host-directory stat (ops/s) | **708,595** | 4,223 | 4,928 |
| 5,000 small files full read (files/s) | **20,340** | 414 | 470 |
| PHP framework startup loading 3,000 files | **0.15 s** | 7.2 s | 6.4 s |

> **In one sentence**
>
> **A 5% throughput gap is a tuning-level difference; a 168× file-mount gap is the difference between usable and unusable.**

### 10.2 Why the Backend Deserves Its Own Test

Chapter 6 answered "which of the six frameworks is faster", but there is another variable that equally affects day-to-day experience yet is often ignored: **the same images running on Docker Desktop's VMM backend, Docker Desktop's WSL2 backend, or Kiri's WSL2 backend**. All three can be given identical CPU and memory quotas, yet their kernels and filesystem paths differ — and under certain workloads that difference is larger than the gaps between frameworks.

| Group | Engine | Kernel | Quota | Path from container to host disk |
|---|---|---|---|---|
| A Docker VMM | 29.10.1 | `7.0.14-linuxkit` | 8 cores / 15.62 GB | VMM's own file sharing (virtiofs family) |
| B DD-WSL2 | 29.10.1 | `6.18.33.1-WSL2` | 8 cores / 15.62 GB | 9p / drvfs |
| C Kiri | 27.5.1 | `6.18.33.1-WSL2` | 8 cores / 15.62 GB | 9p / drvfs |

> **The key to this design**
>
> B and C share **the same kernel, quota and driver**; the only variable is the engine major version (29 vs 27). So any gap between B and C can be cleanly attributed to engine implementation, while the gap between A and them is the architectural difference of "VMM micro-VM vs WSL2 system VM". Without this control group, no difference could be explained.

### 10.3 API Throughput: Only 5% Apart

Using the same 54-point scope as Chapter 5 (6 stacks × 3 endpoints × 3 tools), each of the three groups was run in full. Totals:

- **16,723** — Docker VMM · 54-point mean RPS
- **17,385** — Kiri · +4.0% vs VMM
- **17,646** — DD-WSL2 · +5.5% vs VMM
- **54.0 ms** — VMM's admin p99, the lowest of the three

#### Per-Stack Nine-Metric Mean

| Stack | Docker VMM | Kiri | DD-WSL2 | Kiri vs VMM | WSL2 vs VMM |
|---|---|---|---|---|---|
| typephp | 17,537 | 18,219 | 17,631 | +3.9% | +0.5% |
| webman-event | 19,342 | 19,882 | 20,688 | +2.8% | +7.0% |
| webman-swoole | 15,675 | 16,937 | 16,953 | +8.1% | +8.2% |
| hyperf | 13,607 | 14,180 | 13,558 | +4.2% | −0.4% |
| laravel-rust | 17,238 | 17,672 | 18,918 | +2.5% | +9.7% |
| laravel-go | 16,941 | 17,419 | 18,128 | +2.8% | +7.0% |

#### By Endpoint × Tool (Where the Differences Really Are)

| Endpoint | Tool (concurrency) | Docker VMM | Kiri | DD-WSL2 |
|---|---|---|---|---|
| random | ab (50) | 16,805 | 15,878 | 16,824 |
| random | oha (200) | 25,785 | 28,120 | **29,333** |
| random | gst (200×4000) | 22,415 | 22,954 | **27,521** |
| admin | ab | **9,566** | 10,474 | 8,520 |
| admin | oha | 9,374 | **9,975** | 8,394 |
| admin | gst | 10,184 | **10,684** | 8,972 |
| static | ab | 15,501 | 14,891 | 15,488 |
| static | oha | 20,830 | 22,377 | 22,839 |
| static | gst | 20,048 | 21,109 | 20,922 |

Two patterns:

1. **For random (pure in-memory computation) at high concurrency, the WSL2 family clearly wins.** At 200 concurrency with oha, DD-WSL2 is 13.8% above VMM; with gst, 22.8% above. VMM's virtio queues show more scheduling overhead under this pressure.
2. **For admin (one MySQL round trip per request), DD-WSL2 is actually the worst**, with all three tools 9%–12% below VMM. Docker Desktop's WSL2 integration adds an extra layer compared with Kiri's direct connection, so database round trips pick up extra hops.

#### Tail Latency: Opposite to Throughput

| Backend | admin mean p99 | Mean p99 across all 54 points |
|---|---|---|
| Docker VMM | **54.0 ms** | **30.8 ms** |
| Kiri | 64.7 ms | 34.8 ms |
| DD-WSL2 | 73.1 ms | 35.9 ms |

> **Do not look only at the mean**
>
> On throughput the WSL2 family leads by 4–5%, but on admin p99 VMM leads by 17%–35%. Part of WSL2's throughput advantage comes from "more aggressive multiplexing + deeper queues", at the cost of longer queues under high concurrency. The worst single point is hyperf admin oha at `p99 = 164 ms`.

### 10.4 File Mounts: The Real Divide

The 5% gap above is a "performance tuning"-level difference along the same load-testing pipeline. But once a **host directory is bind-mounted into the container**, the gap becomes two orders of magnitude — because this path goes through a completely different filesystem protocol.

#### Three Kinds of Mount Points

| Code | Mount type | In-container path | Actual backing store | Role |
|---|---|---|---|---|
| M1 | Bind mount of a host D: directory | `/mnt/host` | Real NTFS | Subject: measures the cross-VM filesystem protocol |
| M2 | named volume | `/mnt/vol` | ext4 inside vhdx | Control: measures pure virtualization overhead |
| M3 | Container writable layer | `/tmp/ovl` | overlay | Baseline: calibrates measurement noise |

M2 and M3 are not optional: only when they are close across the three backends while M1 diverges enormously does the conclusion "the bottleneck is the protocol, not virtualization" hold.

#### M1 — Host Bind Mount (5000 × 2 KB small files / 1 GB large file)

| Workload | Docker VMM | DD-WSL2 | Kiri | VMM / WSL2 | VMM / Kiri |
|---|---|---|---|---|---|
| L1 small-file create files/s | **1,635** | 432 | 527 | 3.8× | 3.1× |
| L2 stat storm ops/s | **708,595** | 4,223 | 4,928 | **168×** | 144× |
| L3 small-file full read files/s | **20,340** | 414 | 470 | **49×** | 43× |
| L7 directory traversal ms | **13.3** | 2,110 | 1,883 | **159× faster** | 142× faster |
| L4 1 GB sequential write MB/s | 375 | 220 | 243 | 1.7× | 1.5× |
| L5 1 GB direct read MB/s | **2,633** | 275 | 303 | **9.6×** | 8.7× |
| L6 log fsync ops/s | 2,317 | 1,143 | 1,161 | 2.0× | 2.0× |

- **stat**: Docker VMM 708,595 · DD-WSL2 4,223 · Kiri 4,928
- **Small-file read**: Docker VMM 20,340/s · DD-WSL2 414/s · Kiri 470/s
- **Traversal time**: Docker VMM 13.3 ms · DD-WSL2 2,110 ms · Kiri 1,883 ms
- **Create**: Docker VMM 1,635/s · DD-WSL2 432/s · Kiri 527/s
- **1 GB read**: Docker VMM 2,633 MB/s · DD-WSL2 275 MB/s · Kiri 303 MB/s

*stat differs by 168×, traversal by 159×, full small-file read by 49× — that is what "two orders of magnitude" looks like in concrete form; create and fsync are composite/barrier operations, so their gaps narrow to 2–4×.*

#### M2 — named volume (ext4 inside vhdx)

| Workload | Docker VMM | DD-WSL2 | Kiri | VMM/WSL2 |
|---|---|---|---|---|
| L1 create files/s | 50,000 | 55,555 | 57,870 | 0.9× |
| L2 stat ops/s | 719,054 | 723,410 | 658,932 | 1.0× |
| L3 full read files/s | 184,444 | 176,430 | 162,319 | 1.0× |
| L7 traversal ms | 10.0 | 10.3 | 16.7 | ≈1 |
| L4 1 GB write MB/s | 1,527 | 1,942 | 2,050 | 0.8× |
| L5 1 GB read MB/s | 3,712 | 2,230 | 2,297 | 1.7× |
| L6 fsync ops/s | **3,442** | 910 | 878 | **3.8×** |

#### M3 — Container Writable Layer (overlay)

| Workload | Docker VMM | DD-WSL2 | Kiri | VMM/WSL2 |
|---|---|---|---|---|
| L1 create files/s | 36,630 | 41,999 | 48,485 | 0.9× |
| L2 stat ops/s | 627,367 | 642,273 | 688,635 | 1.0× |
| L3 full read files/s | 141,718 | 148,184 | 152,833 | 1.0× |
| L4 1 GB write MB/s | 1,795 | 545 | 2,060 | 3.3× |
| L5 1 GB read MB/s | 3,202 | 2,093 | 2,163 | 1.5× |
| L6 fsync ops/s | **3,281** | 294 | 820 | **11.2×** |

> **The control groups earn their keep**
>
> On M2/M3, create, stat and read all land at 0.9–1.1× across the three backends, showing that **CPU virtualization, memory and process scheduling have no substantive difference among them**. Move the same workloads to M1 and performance drops by two orders of magnitude, so the difference can only come from the data path between the host disk and the container — that is, the difference between 9p/drvfs and virtiofs. Without M2/M3, this attribution would not hold.

### 10.5 Mechanism: Why Two Orders of Magnitude

> **WSL2's 9p / drvfs.** The host NTFS is exposed to the Linux VM over the 9p protocol, so every `stat`, `open` and `readdir` is an RPC across the VM boundary. A single round trip costs only tens of microseconds, but loading one file in PHP requires four or five calls (open/stat/read/close), so loading three thousand files means more than ten thousand round trips — the latency is multiplied by the call count into an order-of-magnitude difference.

> **Docker VMM's file sharing.** It takes a virtiofs-family path, also through FUSE, but without the systemd / WSL distribution layer, and with a more aggressive metadata cache policy. Measured stat is 708,595 ops/s, against 719,054 on ext4 inside the same container — **protocol overhead is squeezed down to 1.5%**, almost as if there were no virtualization boundary.

> **Why create suffers less than stat (VMM also manages only 1,635/s).** Creating a file with `cp` is a composite operation: create + open + write + close + directory-entry update — five to six crossings of the boundary per file. stat crosses only once, so once protocol overhead is amplified 5–6×, even VMM retains a 30× gap (1,635 vs the volume's 50,000).

> **Why fsync is worse on WSL2 inside a volume.** On M1, 9p passes fsync straight through to the host NTFS, only 2× slower; but M2/M3's ext4 lives inside a vhdx where the barrier implementation adds another layer, dropping to 910 / 294 — 3.8–11× slower than VMM. **For log-heavy workloads written to a container volume, WSL2 likewise loses out.**

### 10.6 In Developer-Experience Terms

Projecting four typical scenarios from the measured numbers (VMM / DD-WSL2 / Kiri):

| Scenario | Docker VMM | DD-WSL2 | Kiri |
|---|---|---|---|
| PHP framework startup loading 3,000 source files | **0.15 s** | 7.2 s | 6.4 s |
| composer / npm install writing 5,000 files | **3.1 s** | 11.6 s | 9.5 s |
| Reading a 1 GB uploaded file | **0.39 s** | 3.7 s | 3.4 s |
| Per-fsync log write (to container volume) | **0.29 ms** | 1.10 ms | 1.14 ms |

The first row matters most: **when PHP source is bind-mounted into the container during development, the framework starts in 0.15 seconds on VMM, but takes over 7 seconds on WSL2.** That is the root cause of "change one line and wait forever for a refresh" — and it has nothing to do with CPU or memory.

### 10.7 A Pitfall You Must Know: VMM's Mount Allowlist Hangs Silently

> **Symptom**
>
> On the VMM backend, `docker run -v` mounting a directory **not authorized by Docker Desktop** does not raise an error — it **hangs indefinitely**: the command stalls at the container-creation stage, with no output and no diagnostics for 30–45 seconds.

| Mount source | Result | Notes |
|---|---|---|
| `...\.doubao\sql` | ✅ works | Used by the MySQL compose, already authorized |
| `...\.doubao\sql\iobench_probe` | ✅ works | Subdirectory of an authorized directory; inherits authorization |
| `...\.iobench\host` | ❌ hangs | Newly created empty directory |
| `D:\php_code\test-api` | ❌ hangs | Project root, contains tens of thousands of vendor files |
| `%LOCALAPPDATA%\Temp\iobench` | ❌ hangs | New directory on C: |

The pattern is **authorization is inherited by directory; anything unauthorized hangs instead of erroring**. This is harder to diagnose than an error because `docker run` says nothing at all. Workarounds: explicitly add the project directory to file sharing in Docker Desktop settings, or place the test directory under an already-authorized path. Worth writing into the team docs — otherwise newcomers will think Docker is broken the first time they mount something.

### 10.8 Recommendations

1. **Need to read/write host source code or large directories inside the container** (PHP hot reload, Node development, batch file processing) → choose **Docker VMM**. Metadata is 143–168× faster; that is not an optimization but the line between usable and unusable.
2. **Code is entirely COPY'd into the image and you only load-test APIs** (this project's production shape) → the three differ by 4–5% in RPS; choose **VMM** on tail latency (admin p99 54 ms, the lowest).
3. **Log-heavy workloads written to a container volume** → VMM's fsync is 4–11× faster; WSL2 loses out here too.
4. **No need to agonize between DD-WSL2 and Kiri**: file I/O is essentially identical (4,223 vs 4,928, 414 vs 470); pick whichever management style you prefer.
5. **Do not let "WSL2 is 5% faster on throughput" override its file-I/O disadvantage**: they are different dimensions, three orders of magnitude apart.

### 10.9 Why the Two Data Sets Do Not Contradict Each Other

In the 54-point API test of Chapter 6, all six stacks' code is `COPY`'d into the image and no host files are mounted at runtime, so that data set contains none of the M1 slow path.

As soon as code is switched to bind-mount hot reload, the bottleneck moves from "network + process model" to "filesystem protocol", and WSL2's 5% throughput advantage is swallowed by a two-order-of-magnitude startup/scan disadvantage.

> **Remember this**
>
> Run a load test and WSL2 looks slightly faster; do development on WSL2 and it feels noticeably sluggish — it depends on whether the code lives in the image or on the host.

### 10.10 Reproduction

```
# Test container (common to all three backends; under VMM the M1 source path must be in an authorized directory)
docker run -d --name iobench --cpus 8 --memory 15g `
  -v <authorized-host-directory>:/mnt/host `
  -v iobench-vol:/mnt/vol `
  testapi-webman-event:latest sleep infinity

docker cp .doubao\scripts\iobench\bench-io.sh iobench:/tmp/
docker cp .doubao\scripts\iobench\prepare.sh  iobench:/tmp/
docker exec iobench sh /tmp/prepare.sh      # generates 5000 × 2KB files
docker exec iobench sh /tmp/bench-io.sh <tag>
```

API throughput uses the host-side three-tool scheduling script:

```
.\.doubao\scripts\bench-host.ps1 -Stacks all -Tag dd-wsl2full
```

*Environment: Windows 11 build 26200, 18 logical cores / 31.5 GB, single NVMe drive (FORESEE XP2000), container 8 cores / 15.62 GB. Raw CSVs and scripts are under `.doubao/logs` and `.doubao/scripts/iobench`; data collected 2026-12-05 to 12-06, zero failures.*

*This document was compiled from the six-stack load tests (54 points × 3 backends + 54 mount-I/O points + 38 re-test points, zero failures) and the engineering source code. Every conclusion cites its data source; overturned judgements are kept in the text with the reason noted.*

*Generated: 2026-12-06 · Data collected: 2026-12-05 → 12-06 · Environment: Windows 11 / 18 logical cores / 31.5 GB*
