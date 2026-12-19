---
title: "doudizhu-typephp"
date: 2026-12-17
weight: 1
slug: "doudizhu-typephp"
description: "Three.js 3D 斗地主 + TypePHP/Swoole AOT 后端的全栈项目，支持单机 AI 与 WebSocket 联机对战"
---

# doudizhu-typephp

## 项目地址：https://github.com/zh7314/doudizhu-typephp

3D 斗地主全栈项目：**Three.js 前端（`web_ui`）+ TypePHP/Swoole AOT 后端（`ddz-typephp`）**。单机模式对阵两位 AI，联机模式三位真人通过 WebSocket 实时对战（服务端权威判牌）。

| 目录 | 说明 |
| --- | --- |
| `web_ui/` | 前端：Three.js 3D 牌桌 + HUD + 单机 AI + 联机大厅/网络层 |
| `ddz-typephp/` | 后端：TypePHP Skeleton（Swoole AOT 二进制），含斗地主房间/对局服务与静态资源托管 |
| `images/` | 界面截图（开始、对局、结算、规则、联机大厅、联机对局） |

## 快速开始

**启动后端（含前端页面，9501）**

```bash
cd ddz-typephp
docker compose up -d --build app
# 浏览器打开 http://localhost:9501/  （HTTP / WebSocket 同端口同源）
```

**改前端后重新部署**

```bash
cd web_ui
npm install
npm run build          # 生成 dist/：index.html + styles.css + game.js（自动刷新 ?v=）
Copy-Item dist\* ..\ddz-typephp\public\ -Recurse -Force
# 容器 :ro 挂载 public/，复制完刷新页面即生效，无需重启容器
```

## 界面预览

**开始页**

![开始页](images/start.png)

**对局**

![对局](images/play.png)

**结算页**

![结算页](images/result.png)

**规则**

![规则](images/rules.png)

**联机大厅**

![联机大厅](images/lobby.png)

**联机对局**

![联机对局](images/online.png)

---

## 前端：`web_ui`（摘自 web_ui/README.md）

浏览器里直接开局的 3D 斗地主。打包产物为 IIFE 格式的 `dist/game.js`，单机模式不依赖服务器，双击 `index.html` 即可离线运行；联机模式通过 9501 端口的 `/ws` 接入后端。

- **快速开始**：单机双击 `index.html`，或 `npm run serve` → `http://localhost:5173`（仅单机）；联机访问 `http://localhost:9501/`，首页点「联机对战」→ 输入昵称进大厅 → 新建一局或输入 6 位房码加入，满 3 人自动开局。
- **玩法**：开局叫地主（先叫者为地主并拿 3 张底牌，三家不叫重发，最多 3 次按手牌强度指派）；点击手牌选中/取消，点「出牌」或「提示」；炸弹、王炸、春天翻倍；积分存 `localStorage`；右上角可开关音效、查看规则、重开。
- **特性**：
  - 3D 牌桌：绒面圆桌 + 金色桌沿 + 程序化花色圆环，环境光反射、浮尘粒子、阴影。
  - 程序化卡牌：54 张牌面全部 Canvas 绘制（角标、点数、花色、金框、纸纹、牌背金徽、大小王竖排 JOKER）。
  - 完整动画：发牌飞行、底牌翻开、选牌上浮、出牌抛物线、摊牌、结算撒花，自带补间库。
  - 完整规则：单/对/三、三带一/二、顺子、连对、飞机及带牌、四带二/两对、炸弹、王炸，判定与合法走法枚举报在 `src/rules.js`，带单元测试。
  - AI 对手：按「剩余手数」贪心估值，队友不抢、危险上炸弹、能走完就走完，叫地主也看手牌强度。
  - 联机对战：取票 → `auth.login` → 请求/响应配对；建房/房码加入、座位准备、满 3 人自动开局、倒计时超时托管、断线自动重连与 `ddz.sync` 牌局恢复、实时 RTT 延迟角标。
  - 界面：暗绿 + 香槟金玻璃拟态 HUD，三家信息面板、出牌气泡、Toast、开始页、规则页、结算页、联机大厅，自适应窗口比例。
- **开发命令**：

| 命令 | 作用 |
| --- | --- |
| `npm run build` | `src/*.js` → `dist/game.js`（并组装 `dist/index.html`、`dist/styles.css`，刷新 `?v=`） |
| `npm run watch` | 改动自动重建 |
| `npm test` | 规则引擎单元测试（`node --test`） |
| `npm run serve` | 本地静态服务器（5173） |

  依赖只有 `three`（0.181）和 `esbuild`，无框架。改完源码必须 `npm run build`（或开着 `watch`）。

- **目录**：`index.html` / `styles.css`（页面与样式）、`build.mjs`（esbuild 打包）、`server.mjs`（本地静态服务）、`src/`（`main.js` 主控、`lobby.js` 联机大厅、`net.js` 网络层、`rules.js` 规则、`ai.js` AI、`stage.js` 3D 场景、`cards3d.js` 卡牌工厂、`textures.js` 程序化贴图、`anim.js` 补间、`ui.js` HUD、`audio.js` WebAudio 音效）、`test/rules.test.js`、`dist/game.js`。
- **调试参数**：`?table=1` 只显示牌桌、`?auto=1` 自动开局、`?bot=1` 全部交给 AI、`?fast=1` 补间快进、`?debug=1` 状态面板；`?api=` / `?ws=` 可覆盖后端地址。`window.__DDZ__` 暴露 `G / ui / stage / animator`。
- **说明**：AI 为启发式估值（非搜索型）；联机服务端权威，同一浏览器开多个标签页即可本地三人测试（`uid` 按标签页隔离）；无账号系统，单机积分仅存本地；音效由 WebAudio 实时合成，无音频文件。

## 后端：`ddz-typephp`（摘自 ddz-typephp/README.md）

骨架 = **TypePHP（Swoole 官方 PHP AOT 编译器）+ Swoole**，调用习惯对齐 webman：`app/` 写业务、`config/` 写配置、路由表登记 handler；本项目在其上承载斗地主联机房间/对局服务（`app/Game`、`app/WebSocket`）并托管 `public/` 下的游戏前端。

### 框架设计

- **三条硬约束**：bin 模式全局作用域只允许声明（配置全是 `final class` + 常量/静态方法，入口只有 `main.php` 的 `main()`）；恒开严格类型、原生类型直映 C++；运行期不加载代码，类在编译期静态链接。
- **分层**：`app/`（Controller / Service / Middleware / Server / Tcp / WebSocket / Timer / Event / Listener / Wire）→ `vendor/typephp-skeleton-core/`（kernel、http、route、server、database、orm、schema、redis、cache、session、validation、event、rate-limiter、captcha、cors、log、config、contracts 共 18 个组件包）→ contracts + PHP 原生 + ext。依赖单向向下，只有 `kernel` 组合根可依赖全部。
- **请求管道**（`Kernel\App::handle()`，开发期与二进制同一条）：① 静态文件直出 → ② 路由前中间件（CORS 预检在此短路）→ ③ 路由匹配（404 fallback / 405 + Allow）→ ④ 中间件洋葱（全局 → 控制器 → 路由 → 方法）→ ⑤ 参数注入（`{id:\d+}` 按类型转换）→ ⑥ 返回值归一化为 `{"code":0,"data":...}`，异常由 ExceptionHandler 统一错误体。
- **装配**：无运行期容器与反射。`php tools/wire/generate.php` 读 `app/Wire/Providers.php` 与 `config/Route.php` 生成 `app/Generated/Wire.php`（显式 `new`，提交进仓库），`--check` 只校验不写盘。
- **进程模型**：1 master + N worker（`Swoole\Http\Server`）；同一端口 9501 按路径分流 `/` HTTP、`/ws` WebSocket、`/events` SSE；TCP 另开 9502；SIGTERM 优雅停机；Redis 负责跨副本中继（`sse:relay` / `ws:relay`）与缓存/session，连不上自动降级为只投本副本。
- **配置**：`Config\Xxx::CONST` 为默认值，`TYPEPHP_SKELETON_` + 键路径可覆盖，统一经 `Config\Repository::get()` 读取，未登记键会打 warning。
- **扩展点**：新增接口改 `Config\Route::routes()`；新增中间件实现 `Contracts\MiddlewareInterface` 并注册进 `Config\Middleware` 的 preRouting / global / controllers / methods 四层；控制器新依赖写进 `App\Wire\Providers` 后重跑 Wire 生成器；通用能力下沉为组件包。
- **刻意不做**：运行期容器/反射、配置文件 `return [...]`、多副本 `SO_REUSEPORT`、依赖 `eval`/动态 include 的第三方库。

### 编译与运行

两条编译管线互不共用产物：

| 命令 | 编译位置 | 产物去向 |
| --- | --- | --- |
| `docker compose up -d --build app` | 镜像 builder 阶段 | 只进镜像 `/app/typephp-app`，宿主看不到 |
| `docker compose --profile aot run --rm dist` | 一次性容器 `compile.sh` | 宿主 `dist/typephp-app-<YYYYmmdd-HHMMSS>` |

```bash
docker compose --profile aot run --rm dist     # 1. 编译源码 → dist/typephp-app-<时间戳>（可选）
docker compose up -d --build app               # 2. 构建镜像 + 起容器（默认 9501）
curl -s http://localhost:9501/doctor           # 3. 验证
```

### 接口一览

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/doctor` | 运行时自检：PHP 版本 / SAPI / 扩展 / worker 状态 |
| GET | `/api/test/random` | 纯计算链路（路由 → 控制器 → JSON） |
| GET | `/api/test/admin` | 数据链路：连接池 → PDO → `typephp_test.admin` 随机一条（需启用已注释的 mysql80） |
| GET | `/api/test/static` | 静态文件链路：`public/test/demo.html` |
| WS | `/ws` | WebSocket，与 HTTP 共用 9501 监听器（本项目斗地主联机走这里） |
| GET | `/events` | SSE 长连接（15s 心跳） |
| TCP | `9502` | `line` 分帧 Echo：`ping`→`pong`、`quit` 关闭、其它回 `echo:<帧>`，单帧上限 64KB（compose 未映射，宿主需自行加 `9502:9502`） |

统一响应：成功 `{"code":0,"data":{...}}`，失败 `{"code":<http状态码>,"message":"..."}`；404/405、OPTIONS 204 + CORS 头（路由前中间件）。

### 依赖服务

**目前 compose 只启用 `redis` 一个依赖服务**（`app` 通过 `depends_on` 等它健康后再起）：

| 服务 | 镜像 | 宿主端口 | 容器内地址 | 用途 |
| --- | --- | --- | --- | --- |
| `redis` | `redis:7-alpine` | 6379 | `redis:6379` | SSE/WS 跨副本中继、缓存、session |

服务名不能改（`config/Redis.php` 默认 host 写死 `redis`）。Redis 不可用时应用自动降级为「只投本副本」，接口本身不受影响。

`mysql80`（MySQL 8.0，`/api/test/admin` 数据链路用）在 `docker-compose.yml` 中已整块注释、默认不启动；只有需要该测试接口时才取消注释启用，届时服务名必须是 `mysql80`，初始化 SQL 仅在数据目录为空时执行一次（改 SQL 需 `docker compose down` → `docker volume rm ddz-mysql80` → `docker compose up -d`，会丢数据）。