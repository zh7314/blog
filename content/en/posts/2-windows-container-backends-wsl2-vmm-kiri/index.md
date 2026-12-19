---
title: "Windows Container Virtualization Backends Compared: WSL2 / VMM / Kiri"
date: 2026-12-17
weight: 2
slug: "windows-container-backends-wsl2-vmm-kiri"
description: "The same images on Docker VMM, DD-WSL2 and Kiri: API throughput and file-mount comparison across three virtualization backends"
---

# Windows Container Virtualization Backends Compared: WSL2 / VMM / Kiri

> Same image, three container backends: API throughput differs by only 5%, file mounts differ by 168×.

> On a single Windows 11 workstation, with the same set of images, the same MySQL and the same API, containers were run on Docker Desktop's VMM backend, Docker Desktop's WSL2 backend, and Kiri. The conclusion: **for API load testing the three are nearly identical, but for development with bind-mounted source code the gap is two orders of magnitude.**

## Bottom Line Up Front

| Dimension | Docker VMM | DD-WSL2 | Kiri |
|---|---|---|---|
| 54-point API mean (RPS) | 16,723 | **17,646** | 17,385 |
| admin mean p99 | **54.0 ms** | 73.1 ms | 64.7 ms |
| Host-directory stat (ops/s) | **708,595** | 4,223 | 4,928 |
| 5,000 small files full read (files/s) | **20,340** | 414 | 470 |
| PHP framework startup loading 3,000 files | **0.15 s** | 7.2 s | 6.4 s |

In one sentence: **a 5% throughput gap is a tuning-level difference; a 168× file-mount gap is the difference between usable and unusable.**

---

## 1. Why the "backend" Deserves Its Own Test

When people discuss container performance they usually look at the framework, the language and the process model. But which virtualization backend the container runs on also shapes the experience, and this variable is easy to misjudge — because the CPU and memory quotas can be set identically across all three backends; only the kernel and the filesystem path differ.

The three groups in this test:

| Group | Engine | Kernel | Quota | Host access path |
|---|---|---|---|---|
| A | Docker Desktop 29.10.1 (VMM) | `7.0.14-linuxkit` | 8 cores / 15.62 GB | Docker VMM's own file sharing (virtiofs family) |
| B | Docker Desktop 29.10.1 (WSL2) | `6.18.33.1-WSL2` | 8 cores / 15.62 GB | 9p / drvfs |
| C | Kiri 27.5.1 (WSL2) | `6.18.33.1-WSL2` | 8 cores / 15.62 GB | 9p / drvfs |

The key to this design: **B and C share the same kernel, the same quota and the same driver; the only difference is the major engine version (29 vs 27).** So any gap between B and C can be cleanly attributed to engine implementation, while the gap between A and them is the architectural difference of "micro-VM vs system VM".

Without this control group, none of the numbers below could be explained.

---

## 2. API Throughput: Only 5% Apart

The scope is six stacks × three endpoints × three tools = 54 points; each stack is warmed up for 8 seconds and then load-tested serially, with zero failures across the board.

### Totals

- Docker VMM: **16,723**
- Kiri: **17,385** (+4.0%)
- DD-WSL2: **17,646** (+5.5%)

### Per Stack (nine-metric mean)

| Stack | Docker VMM | Kiri | DD-WSL2 | WSL2 vs VMM |
|---|---|---|---|---|
| typephp | 17,537 | 18,219 | 17,631 | +0.5% |
| webman-event | 19,342 | 19,882 | 20,688 | +7.0% |
| webman-swoole | 15,675 | 16,937 | 16,953 | +8.2% |
| hyperf | 13,607 | 14,180 | 13,558 | −0.4% |
| laravel-rust | 17,238 | 17,672 | 18,918 | +9.7% |
| laravel-go | 16,941 | 17,419 | 18,128 | +7.0% |

### The Real Story Is at the Endpoint Level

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

Two patterns stand out:

1. **For random (pure in-memory computation) at high concurrency, the WSL2 family clearly wins.** At 200 concurrent connections with oha, DD-WSL2 is 13.8% higher than VMM; with gst it is 22.8% higher. Under this pressure VMM's virtio queues show more scheduling overhead.
2. **For admin (one MySQL round trip per request), DD-WSL2 is actually the worst**, with all three tools 9%–12% below VMM. Docker Desktop's WSL2 integration adds an extra layer compared with Kiri's direct connection, so database round trips pick up extra hops.

### Tail Latency: Opposite to Throughput

| Backend | admin mean p99 | Mean p99 across all 54 points |
|---|---|---|
| Docker VMM | **54.0 ms** | **30.8 ms** |
| Kiri | 64.7 ms | 34.8 ms |
| DD-WSL2 | 73.1 ms | 35.9 ms |

On throughput, WSL2 leads by 4–5%; on admin p99, VMM leads by 17%–35%. Part of WSL2's throughput advantage comes from "more aggressive multiplexing + deeper queues", at the cost of longer queues under high concurrency. The worst single point is hyperf admin oha at `p99 = 164 ms`.

**Looking at the mean alone leads to the wrong conclusion.**

---

## 3. File Mounts: The Real Divide

The 5% gap above is a "performance tuning"-level difference when measured along the same load-testing pipeline. But once a host directory is bind-mounted into the container, the gap becomes two orders of magnitude.

### Three Mount Types, None Dispensable

| Code | Mount | In container | Backing storage | Role |
|---|---|---|---|---|
| M1 | Host D: drive bind mount | `/mnt/host` | Real NTFS | The subject: measures the cross-VM protocol |
| M2 | named volume | `/mnt/vol` | ext4 inside vhdx | Control: measures pure virtualization overhead |
| M3 | Container writable layer | `/tmp/ovl` | overlay | Baseline: calibrates noise |

**M2 and M3 are not optional.** Only when they are close across all three backends while M1 diverges enormously does the conclusion "the bottleneck is the protocol, not virtualization" hold.

### M1: Host Bind Mount

Workload: 5,000 small 2 KB files + one 1 GB file; each item gets 1 warm-up round + mean of 3 rounds.

| Workload | Docker VMM | DD-WSL2 | Kiri | VMM / WSL2 |
|---|---|---|---|---|
| Small-file create (files/s) | **1,635** | 432 | 527 | 3.8× |
| stat storm (ops/s) | **708,595** | 4,223 | 4,928 | **168×** |
| Small-file full read (files/s) | **20,340** | 414 | 470 | **49×** |
| Directory traversal (ms) | **13.3** | 2,110 | 1,883 | **159× faster** |
| 1 GB sequential write (MB/s) | 375 | 220 | 243 | 1.7× |
| 1 GB direct read (MB/s) | **2,633** | 275 | 303 | **9.6×** |
| Log fsync (ops/s) | 2,317 | 1,143 | 1,161 | 2.0× |

```
stat, linear scale:
Docker VMM  ████████████████████████████████████████  708,595
DD-WSL2     ▏                                          4,223
Kiri        ▏                                          4,928
```

### M2: named volume (ext4 inside vhdx)

| Workload | Docker VMM | DD-WSL2 | Kiri | VMM/WSL2 |
|---|---|---|---|---|
| Create files/s | 50,000 | 55,555 | 57,870 | 0.9× |
| stat ops/s | 719,054 | 723,410 | 658,932 | 1.0× |
| Full read files/s | 184,444 | 176,430 | 162,319 | 1.0× |
| Traversal ms | 10.0 | 10.3 | 16.7 | ≈1 |
| 1 GB write MB/s | 1,527 | 1,942 | 2,050 | 0.8× |
| 1 GB read MB/s | 3,712 | 2,230 | 2,297 | 1.7× |
| fsync ops/s | **3,442** | 910 | 878 | **3.8×** |

### M3: Container Writable Layer (overlay)

| Workload | Docker VMM | DD-WSL2 | Kiri | VMM/WSL2 |
|---|---|---|---|---|
| Create files/s | 36,630 | 41,999 | 48,485 | 0.9× |
| stat ops/s | 627,367 | 642,273 | 688,635 | 1.0× |
| Full read files/s | 141,718 | 148,184 | 152,833 | 1.0× |
| 1 GB write MB/s | 1,795 | 545 | 2,060 | 3.3× |
| 1 GB read MB/s | 3,202 | 2,093 | 2,163 | 1.5× |
| fsync ops/s | **3,281** | 294 | 820 | **11.2×** |

### The Control Groups Deliver

On M2/M3, create, stat and read all land at **0.9–1.1×** across the three backends, showing that CPU virtualization, memory and process scheduling have **no substantive difference** among them.

Move the same workloads to M1 and performance immediately drops by two orders of magnitude, so the difference can only come from the data path between the host disk and the container — that is, the difference between 9p/drvfs and virtiofs.

**Without M2/M3, this attribution would not hold.**

---

## 4. Mechanism: Why Two Orders of Magnitude

**WSL2's 9p / drvfs.** The host NTFS is exposed to the Linux VM over the 9p protocol, so every `stat`, `open` and `readdir` is an RPC across the VM boundary. A single round trip costs only tens of microseconds, but loading one file in PHP requires four or five calls (open/stat/read/close), so loading three thousand files means more than ten thousand round trips — the latency is multiplied by the call count into an order-of-magnitude difference.

**Docker VMM's file sharing.** It takes a virtiofs-family path, also through FUSE, but without the systemd / WSL distribution layer, and with a more aggressive metadata cache policy. Measured stat is 708,595 ops/s, against 719,054 on ext4 inside the same container — **protocol overhead is squeezed down to 1.5%**, almost as if there were no virtualization boundary.

**Why create suffers less than stat (VMM also manages only 1,635/s).** Creating a file with `cp` is a composite operation: create + open + write + close + directory-entry update — five to six crossings of the boundary per file. stat crosses only once, so once protocol overhead is amplified 5–6×, even VMM retains a 30× gap (1,635 vs the volume's 50,000).

**Why fsync is worse on WSL2 inside a volume.** On M1, 9p passes fsync straight through to the host NTFS, only 2× slower; but M2/M3's ext4 lives inside a vhdx where the barrier implementation adds another layer, dropping to 910 / 294 — 3.8–11× slower than VMM. **For log-heavy workloads written to a container volume, WSL2 likewise loses out.**

---

## 5. In Developer-Experience Terms

| Scenario | Docker VMM | DD-WSL2 | Kiri |
|---|---|---|---|
| PHP framework startup loading 3,000 source files | **0.15 s** | 7.2 s | 6.4 s |
| composer / npm install writing 5,000 files | **3.1 s** | 11.6 s | 9.5 s |
| Reading a 1 GB uploaded file | **0.39 s** | 3.7 s | 3.4 s |
| Per-fsync log write (to container volume) | **0.29 ms** | 1.10 ms | 1.14 ms |

The first row matters most: **when PHP source is bind-mounted into the container during development, the framework starts in 0.15 seconds on VMM, but takes over 7 seconds on WSL2.**

That is the root cause of "change one line and wait forever for a refresh" — and it has nothing to do with CPU or memory.

---

## 6. A Pitfall You Must Know: VMM's Mount Allowlist Hangs Silently

On the VMM backend, `docker run -v` mounting a directory **not authorized by Docker Desktop** does not raise an error — it **hangs indefinitely**: the command stalls at the container-creation stage, with no output and no diagnostics for 30–45 seconds.

Measured matrix:

| Mount source | Result |
|---|---|
| `...\.doubao\sql` (previously used by the MySQL compose) | ✅ works |
| `...\.doubao\sql\iobench_probe` (subdirectory) | ✅ works |
| `...\.iobench\host` (newly created empty directory) | ❌ hangs |
| `D:\php_code\test-api` (project root, includes vendor) | ❌ hangs |
| `%LOCALAPPDATA%\Temp\iobench` (new directory on C:) | ❌ hangs |

The pattern: **authorization is inherited by directory; anything unauthorized hangs instead of erroring.**

This is harder to diagnose than an error because `docker run` says nothing at all. Workarounds: explicitly add the project directory to file sharing in Docker Desktop settings, or place the test directory under an already-authorized path. Worth writing into the team docs — otherwise newcomers will think Docker is broken the first time they mount something.

---

## 7. Recommendations

1. **Need to read/write host source code or large directories inside the container** (PHP hot reload, Node development, batch file processing) → **Docker VMM**. Metadata is 143–168× faster; that is not an optimization but the line between usable and unusable.
2. **Code is entirely COPY'd into the image and you only load-test APIs** → the three differ by 4–5% in RPS; choose **VMM** on tail latency (admin p99 54 ms, the lowest).
3. **Log-heavy workloads written to a container volume** → VMM's fsync is 4–11× faster; WSL2 loses out here too.
4. **No need to agonize between DD-WSL2 and Kiri**: file I/O is essentially identical (stat 4,223 vs 4,928, read 414 vs 470); pick whichever management style you prefer.
5. **Do not let "WSL2 is 5% faster on throughput" override its file-I/O disadvantage**: they are different dimensions, three orders of magnitude apart.

---

## 8. Why the Two Data Sets Do Not Contradict Each Other

In the 54-point API test above, all six stacks' code is `COPY`'d into the image and no host files are mounted at runtime, so that data set contains none of the M1 slow path.

As soon as code is switched to bind-mount hot reload, the bottleneck moves from "network + process model" to "filesystem protocol", and WSL2's 5% throughput advantage is swallowed by a two-order-of-magnitude startup/scan disadvantage.

**Run a load test and WSL2 looks slightly faster; do development on WSL2 and it feels noticeably sluggish — it depends on whether the code lives in the image or on the host.**

---

## 9. Reproduction

```powershell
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

```powershell
.\.doubao\scripts\bench-host.ps1 -Stacks all -Tag dd-wsl2full
```

Environment: Windows 11 build 26200, 18 logical cores / 31.5 GB, a single NVMe drive (FORESEE XP2000), container limited to 8 cores / 15.62 GB.

---