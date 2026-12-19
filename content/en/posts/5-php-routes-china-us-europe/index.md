---
title: "PHP's Route Debate Is Really About China, the US and Europe's Market Structures"
date: 2026-09-11T10:02:53+08:00
weight: 5
slug: "php-routes-china-us-europe"
description: "China talks webman / Hyperf persistent processes, the US compromises with Octane, Europe sticks to Laravel / Symfony + FPM + OPcache — three PHP routes explained by population, language and market fragmentation"
---

# PHP's Route Debate Is Really About China, the US and Europe's Market Structures

Put PHP developers from the three regions in one room and it sounds like an argument about "which framework is better". But anyone who has worked across those markets knows: **they are not solving the same problem**. The split in technical routes is, at heart, a split in population, language and market structure.

## 1. Three routes

**China: CLI persistent processes are synonymous with high performance.**

- **webman**, built on Workerman
- **Hyperf**, built on Swoole
- And TypePHP (PHP 8 + Swoole, AOT compiled), which I maintain myself

These are classic CLI persistent-process frameworks: the framework and code are loaded into memory once at boot, and requests are served through an event loop and coroutines, removing PHP-FPM's per-request framework bootstrap cost. Their concurrency is basically on par with the first tier of Go and Rust frameworks — for measured numbers, see my other post [Six PHP / Rust / Go Frameworks, One API: Where Do They Differ?](/blog/en/posts/php-rust-go-framework-benchmark/).

Traditional FPM setups — **Yii, ThinkPHP** — still power a huge amount of legacy code, but new high-concurrency workloads, especially consumer-facing APIs and real-time scenarios, increasingly start directly on a persistent framework.

**The US: equally capable of high concurrency, but more "good enough until it isn't".**

Teams that need concurrency also use webman and Hyperf; within the Laravel ecosystem the go-to is **Laravel Octane on Swoole** (with RoadRunner and FrankenPHP as alternatives), running Laravel in a persistent process. But plenty of small and mid-sized SaaS products and internal systems still default to FPM.

**Europe: Laravel / Symfony on FPM with OPcache.**

For simple APIs, Symfony on FPM + OPcache is decent enough; Laravel stays heavy even with OPcache on — every request re-bootstraps the container, registers a pile of service providers and runs facades and middleware — so by default it is genuinely not built for high concurrency. European teams are, by and large, not worried about it.

## 2. Why? Simple: population and countries

**China has 1.4 billion people.** Even a company with a modest user base accumulates millions or tens of millions of users over the years. And the Chinese internet runs on a relentless marketing calendar: flash sales, Spring Festival red packets, livestream commerce, back-to-school promotions — any one of them is an instant traffic spike. Concurrency requirements are high by nature. Performance is not a "nice to optimize later" item; it is a survival issue.

At the same time, the Chinese-speaking base is large enough that going international usually means adding one English site. The language investment is small, so engineering effort can go almost entirely into throughput, latency and stability.

**The US has about 340 million people.** A company with a decent user base accumulates one or two million domestic users over the years; peak concurrency requirements are less extreme than in China. On top of that, a big chunk of American software is B2B SaaS billed per seat, where user counts and request volumes are relatively predictable. But it is still a large market: when FPM genuinely cannot keep up, US teams switch to Octane, Swoole or webman without hesitation — they just don't treat performance as the number-one problem from day one.

English is already an international language, so internationalization usually means adding Spanish or similar — the language dimension is simple too.

**Europe has about 740 million people, but it is not one market.** It is more than forty countries and over twenty official languages. To offer a system to all of Europe you need at least ten common languages; if you only serve one country, the user pool is smaller still. So the first thing European teams think about is usually not concurrency, but **multilingual support**: multilingual content, multiple currencies, VAT rates, invoice formats, address formats, GDPR compliance, local payment methods…

Stack all of that up and the complexity of the system design dwarfs "pushing QPS higher".

## 3. The other kind of complexity you see in European projects

Some European projects I have worked on, frankly, barely consider performance — **as long as it runs and doesn't freeze up, it's fine**. The bar is low. But supporting multiple languages makes the whole system genuinely complicated, and the design philosophy differs enormously from what Chinese teams tend to build.

A few concrete points:

- Multilingual content fallback: what to show when a document exists in German but not French; whether URLs use a `/de/` prefix or a separate domain; how to handle SEO;
- Translation workflow: copy is not hard-coded in the codebase but wired into a CMS and translation platforms;
- Multi-site: one codebase serving sites in a dozen countries, each with its own configuration, payments, logistics and tax rules;
- European CMS and e-commerce platforms treat multilingual and multi-site as table stakes: Symfony-based CMSes such as TYPO3, Ibexa, Sulu and Contao, and e-commerce systems such as Magento, PrestaShop, Shopware and Sylius, are popular precisely because of this market structure.

In projects like these, **FPM + OPcache happens to be the best value choice**: a simple development model, a mature Symfony / Laravel ecosystem, and cheap horizontal scaling in the cloud — not enough capacity, add machines. Traffic curves are flat, and the cost of extra machines is far below the cost of re-architecting onto persistent processes and hiring for it.

## 4. The numbers: default performance of the Symfony ecosystem

[symfony.com/projects](https://symfony.com/projects) lists a set of well-known systems built with Symfony. The table below gives a rough order of magnitude based on public information and community experience, **at default settings with no targeted optimization** — it shows the trend, not a rigorous benchmark:

> Note: QPS depends heavily on machine specs, business logic, caching and database bottlenecks; the same project can differ by an order of magnitude across deployments. The table is only meant to convey scale.

| Project | Category | Estimated QPS (cluster) | Use case | Default QPS per instance (est.) |
| --- | --- | --- | --- | --- |
| Drupal | CMS | 1000–5000 | Government / enterprise portals, large community sites | 300–800 |
| Joomla! | CMS | 300–1000 | SME websites, magazine and media sites | 80–200 |
| Sulu | CMS | 500–1200 | Enterprise portals, content sites | 100–300 |
| Grav | CMS | 100–300 | Lightweight sites, blogs, personal sites | 20–80 (flat-file storage limits concurrency) |
| Concrete CMS | CMS | 300–1000 | Enterprise websites, intranets | 80–200 |
| Contao | CMS | 300–800 | SMEs in the German-speaking region | 80–180 |
| Craft CMS | CMS | 500–1200 | Brand / design studio content sites | 100–300 |
| Fork CMS | CMS | 300–800 | European SME websites | 80–200 |
| Ibexa DXP | CMS | 800–2000 | B2B digital experience / e-commerce portals | 200–500 |
| init CMS | CMS | 300–800 | Embedded CMS inside Symfony projects | 100–250 |
| Kunstmaan CMS | CMS | 800–2000 | Enterprise portals, content marketing | 150–400 |
| Pagekit | CMS | 100–300 | Lightweight personal / SME sites | 30–100 |
| Pico CMS | CMS | 50–150 | Minimal personal sites, blogs | 10–50 |
| Roadiz | CMS | 500–1200 | Enterprise CMS, multi-site | 100–300 |
| Silverstripe CMS | CMS | 500–1200 | Government / enterprise sites (AU/NZ) | 100–300 |
| TYPO3 | CMS | 1000–5000 | Enterprise sites, government, large portals | 300–800 |
| Zikula | CMS | 300–800 | Community / portal sites | 80–200 |
| Magento | E-commerce | 2000–10000 | Mid-to-large retail (B2C/B2B) | 300–800 |
| PrestaShop | E-commerce | 300–1000 | Small and mid-sized retailers | 80–200 |
| Sylius | E-commerce | 500–1500 | Custom e-commerce, premium retail | 100–350 |
| Shopware | E-commerce | 500–1500 | Retail in the DACH region | 100–350 |
| Aimeos | E-commerce | 800–2000 | High-performance e-commerce, multi-vendor | 200–500 |
| EC-CUBE | E-commerce | 300–1000 | Japanese domestic e-commerce | 80–200 |
| OroCommerce | E-commerce | 800–2000 | B2B e-commerce | 200–500 |
| Shopsys | E-commerce | 800–2000 | Mid-to-large e-commerce (Czechia) | 200–500 |
| Spryker | E-commerce | 1000–5000 | Enterprise B2B/B2C e-commerce | 300–800 |
| Thelia | E-commerce | 300–800 | Small and mid-sized e-commerce | 80–200 |
| Symfony | Framework | >5000 | Web applications / API development | 500–2000 (depends on business code) |
| Laravel | Framework | >5000 | Web application development | 400–1500 (after optimization) |
| CakePHP | Framework | 800–2000 | Web application development | 200–600 |
| Yii | Framework | 800–2000 | Web application development (popular in Asia) | 200–600 |
| Lumen | Framework | 1000–5000 | Lightweight APIs / microservices | 500–1500 |

A few takeaways from the table:

1. **Symfony-based CMSes and shops typically sit in the low hundreds of QPS per instance by default**, scaling to a few thousand across a cluster by adding machines. With optimization (page caching, ESI, read replicas, CDN offloading) they get noticeably better, but compared with the default level of persistent-memory frameworks like webman, Hyperf and TypePHP, the gap is still an order of magnitude.
2. **These were never the same class of workload.** Traffic to content sites and shops can largely be absorbed by caches and CDNs, so the engineering focus is "keep requests away from PHP"; Chinese persistent frameworks instead target high-concurrency APIs on a small number of machines, where the focus is "every request itself must be fast".
3. **Laravel does not look bad in this table**, but those are optimized numbers; anyone who has run it on default FPM knows what the real experience is like.

## 5. Europe has an async route too: ReactPHP, AMPHP and the coroutine debate with Swoole

Saying Europe defaults to FPM does not mean Europe has no async or persistent-process solutions. Quite the opposite: several of the most influential **pure-PHP async projects** in the PHP world come from the European community:

- **ReactPHP**: a non-blocking I/O library built on an event loop, Promises and Streams, started around 2012 by Igor Wiedler and long maintained by Christian Lück and other European maintainers. It needs no C extension at all — `composer require react/http` gives you a persistent HTTP / WebSocket server, written in callback-plus-Promise style.
- **AMPHP (Amp)**: started around 2015 by Niklas Keller (kelunik) and Aaron Piotrowski (trowski). Amp v2 was a coroutine implementation on top of generators; v3 is built directly on PHP 8.1 Fibers, with its own Revolt event loop, and reads like synchronous code with an explicit `await`.
- Notably, the **Fibers RFC in PHP 8.1 was driven by kelunik and trowski**. The core only provided the low-level primitive for switching coroutine context — no built-in scheduler or event loop — leaving that space to userland solutions such as Amp / Revolt and ReactPHP.

Swoole represents the other route: coroutines, an event loop and runtime hooks delivered as a C extension. Once hooks are enabled, blocking calls such as `PDO`, `Redis`, `curl` and `sleep` are transparently replaced with non-blocking implementations scheduled by the coroutine scheduler, so existing code runs inside coroutines almost unchanged. Hyperf and most Swoole applications in China take this path.

The debate between the two routes centres on three points:

1. **Coding style**: ReactPHP's callback / Promise chains nest easily; Amp v3 writes async code to look synchronous, at the cost of explicit `await`; Swoole goes furthest, aiming for "don't change the code, let the runtime make it coroutine-based".
2. **The price of transparent hooks**: Swoole's runtime hooks cover a lot, but there is always some extension or function that is not hooked — miss one and it falls back to blocking, stalling the whole worker. Shared global state and static variables across coroutines also make concurrency bugs subtler. ReactPHP / Amp are the opposite: only calls to their own APIs are async; anything else is plain synchronous code with predictable behaviour, at the cost of rewriting your I/O layer against their APIs — your code is "colored".
3. **Performance and deployment**: Swoole is a C extension with better peak performance, but it has to be installed and usually comes with a separate CLI process manager; container images, debugging and production troubleshooting differ from a traditional PHP-FPM setup. ReactPHP / Amp are plain Composer packages that run on stock PHP — faster with `ext-uv` or `ext-event`, falling back to `stream_select` without them — with a small operational burden, at the cost of peak throughput below a C extension.

So the real picture of a European project is not "FPM only": **web requests default to FPM + Laravel / Symfony, while persistent workloads — long-lived connections, queue consumers, crawlers, IoT, WebSocket push — go to ReactPHP or Amp**, alongside Europe-built RoadRunner (an application server written in Go) and FrankenPHP (started by Kévin Dunglas, embedding PHP into Caddy). All of these feel like ordinary PHP projects: no special extension required, no need to change the whole team's coding model — a good fit for the European preference for a standard stack and maintainability.

And precisely because this split has persisted, PHP core still has no built-in unified coroutine scheduler — only the low-level Fiber primitive — leaving the choice in userland. That is both a result of the debate and a reason it continues.

## 6. This is not about who is more advanced

Technical routes are never an aesthetic question; they are the optimum under a set of constraints.

- Europe is not lacking in persistent-runtime engineering: RoadRunner and FrankenPHP both come from European teams, and Symfony has long integrated them. The default route is still FPM, because for most European projects it is **good enough, easy to live with and easy to hire for**.
- The US has the world's largest traffic scenarios, so Octane on Swoole, webman and Hyperf are not obscure topics in North America either — they simply coexist with FPM and get picked per project.
- China's high-concurrency frameworks solve China's problem: tens of millions of users, instant traffic spikes, machine budgets and staffing structures all push toward persistent processes.

The lesson for me is this: **when taking on European clients or overseas projects, what trips you up most is rarely performance — it's underestimating the workload that multilingual support, multi-site and compliance add to the design**. Estimate schedules with the Chinese "single language, single market + high concurrency" mindset and you will almost certainly come up short. Conversely, take the European "good enough is fine" mindset to a Chinese consumer business and it may fall over on launch day.

## 7. Summary

In one sentence:

- **China solves it with concurrency**, because of its huge population, single language and unified market — traffic spikes force frameworks onto persistent processes;
- **The US solves it with compromise**, FPM by default, Octane or webman / Hyperf when it stops coping;
- **Europe solves it with multilingual support**, with its population spread over dozens of countries and more than twenty languages — the complexity lives in i18n and compliance, and performance only has to avoid freezing up.

So when PHP developers from different regions argue about "which framework to use", there is no need to declare a winner — first look at which problem they are solving.