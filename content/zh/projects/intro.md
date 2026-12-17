---
title: "我在做的几个项目"
date: 2026-12-17
weight: 1
description: "TypePHP 框架骨架、六框架压测实验、3D 斗地主与这个博客，以及它们背后的故事"
---

# 我在做的几个项目

平时主要写后端，也喜欢折腾框架性能和各种小项目。下面这几个是最近在维护的，源码都在 GitHub 上（<https://github.com/zh7314>）。每个项目背后的思考、数据和踩过的坑，基本都写成了博客文章，这里只做一份总览。

## 1. typephp-skeleton —— TypePHP 框架骨架

基于 **TypePHP（Swoole 官方 PHP AOT 编译器）+ Swoole** 的常驻进程 Web 框架骨架，API 风格对齐 webman：业务代码在 `app/`，配置在 `config/`，路由注册在 `config/Route.php`。它最大的特点是一切以"能编译成原生二进制"为前提——全局作用域只允许声明、运行时没有反射和容器，依赖在构建期生成。

- 仓库：<https://github.com/zh7314/typephp-skeleton>
- 详细设计、性能画像和边界：看博客文章[《TypePHP Skeleton 框架介绍》](/blog/zh/posts/typephp-skeleton-intro/)

## 2. test-api —— 六框架同机压测实验

一套实验工程：把 typephp、webman（ext-event / ext-swoole 两个变体）、hyperf、laravel-rust、laravel-go 六个栈放在同一台机器、同一个 MySQL、同一组接口语义下，用 ab / oha / go-stress-testing 三个宿主侧工具交叉验证，弄清楚差距到底来自哪里。顺带还比了 Docker VMM、DD-WSL2、Kiri 三种虚拟化后端的 API 吞吐和文件挂载性能。

- 仓库：<https://github.com/zh7314/test-api>
- 数据与结论：[《六个 PHP / Rust / Go 框架跑同一套接口，差在哪里》](/blog/zh/posts/php-rust-go-framework-benchmark/)、[《windows容器虚拟化后端性能对比 wsl2/vmm/Kiri》](/blog/zh/posts/windows-container-backends-wsl2-vmm-kiri/)

## 3. doudizhu-typephp —— 3D 斗地主

一个全栈小项目：**Three.js 前端 + TypePHP/Swoole AOT 后端**。54 张牌全部用 Canvas 程序化绘制，单机模式对阵两个启发式 AI，联机模式三位真人通过 WebSocket 实时对战，由服务端权威判牌。后端直接复用 typephp-skeleton，前端只依赖 three 和 esbuild。

- 仓库：<https://github.com/zh7314/doudizhu-typephp>
- 玩法、界面截图与实现说明：[《doudizhu-typephp》](/blog/zh/posts/doudizhu-typephp/)

## 4. blog —— 这个博客

你正在看的这个站点：Hugo 静态站点，中英文双语，左侧是栏目目录树，顶部有全文搜索（`Ctrl K`），文章里的图片支持全屏预览。内容全部是 Markdown + 纯 CSS/JS，没有引入前端框架，也没有任何第三方统计脚本。

- 仓库：<https://github.com/zh7314/blog>

## 接下来

- 把 TypePHP 骨架的组件包进一步拆开，补齐测试与文档；
- 压测实验补上长稳压测和真实业务接口；
- 把一些小工具和踩坑记录陆续整理成文章。

如果对某个项目感兴趣，欢迎到 GitHub 提 Issue 或者直接发消息交流。