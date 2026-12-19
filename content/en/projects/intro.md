---
title: "A Few Projects I Am Working On"
date: 2026-12-17
weight: 1
description: "The TypePHP framework skeleton and a 3D Dou Dizhu game — and the stories behind them"
---

# A Few Projects I Am Working On

I mostly write backend code, and I enjoy tinkering with framework performance and small side projects. Below are the ones I have been maintaining recently; the source code is on GitHub (<https://github.com/zh7314>). The reasoning, data and pitfalls behind each project have mostly been written up as blog posts, so this page is just an overview.

## 1. typephp-skeleton — the TypePHP framework skeleton

A persistent-process web framework skeleton built on **TypePHP (Swoole's official PHP AOT compiler) + Swoole**, with an API style aligned to webman: business code in `app/`, configuration in `config/`, handlers registered in `config/Route.php`. Its defining trait is that everything assumes "it must compile into a native binary" — the global scope allows declarations only, there is no runtime reflection or container, and wiring is generated at build time.

- Repository: <https://github.com/zh7314/typephp-skeleton>
- Design, performance profile and boundaries: see the blog post [TypePHP Skeleton Framework Introduction](/blog/en/posts/typephp-skeleton-intro/)

## 2. doudizhu-typephp — 3D Dou Dizhu

A small full-stack project: **Three.js frontend + TypePHP/Swoole AOT backend**. All 54 cards are drawn procedurally with Canvas; single-player mode pits you against two heuristic AIs, and online mode lets three real players battle in real time over WebSocket with server-authoritative validation. The backend reuses typephp-skeleton directly; the frontend depends only on three and esbuild.

- Repository: <https://github.com/zh7314/doudizhu-typephp>
- Gameplay, screenshots and implementation notes: [doudizhu-typephp](/blog/en/posts/doudizhu-typephp/)

## What's next

- Split the TypePHP skeleton's component packages further and fill in tests and docs;
- Keep turning small tools and lessons learned into articles.

If any project interests you, feel free to open an issue on GitHub or drop me a message.