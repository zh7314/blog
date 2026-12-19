# 技术博客 · Hugo 双语站

基于 Hugo 的中英文双语技术博客：PHP / Rust / Go 框架性能、容器虚拟化与项目实战。站点挂在 GitHub Pages 项目子路径 `/blog/` 下，由 GitHub Actions 构建并部署。

- 线上地址：<https://zh7314.github.io/blog/>（仓库 `zh7314/blog`）
- 中文 `/zh/`（默认语言），英文 `/en/`
- 构建：Hugo extended ≥ 0.146，CI 固定 `0.171.1`
- 文章列表：首页「最新博客文章」、`/posts/` 合集页、左侧栏均为**倒序**（最新在前）

## 目录结构

```text
blog/
├── .github/
│   ├── scripts/
│   │   └── gitalk_init.py                  # 扫描文章，预建缺失的 Gitalk Issue
│   └── workflows/
│       ├── hugo.yaml                       # GitHub Pages 构建 + 部署
│       └── gitalk-init.yml                 # 推送时自动初始化 Gitalk Issue
├── assets/
│   └── css/
│       ├── main.css                        # 站点主样式
│       └── blog.css                        # 补齐 h3/h4、代码块、窄屏
├── content/
│   ├── zh/                                 # 中文内容（默认语言）
│   │   ├── _index.md                       # 首页
│   │   ├── posts/
│   │   │   ├── _index.md                   # 博客文章合集页（手写倒序表格）
│   │   │   ├── 1-doudizhu-typephp/
│   │   │   │   ├── index.md                # weight: 1，slug: doudizhu-typephp
│   │   │   │   └── images/                 # 文章配图（6 张 png）
│   │   │   ├── 2-windows-container-backends-wsl2-vmm-kiri/index.md
│   │   │   ├── 3-typephp-skeleton-intro/index.md
│   │   │   ├── 4-php-rust-go-framework-benchmark/index.md
│   │   │   └── 5-php-routes-china-us-europe/index.md
│   │   ├── projects/
│   │   │   ├── _index.md                   # 项目介绍合集页
│   │   │   └── intro.md
│   │   └── about/
│   │       ├── _index.md                   # 自我介绍合集页
│   │       └── about-me.md
│   └── en/                                 # 英文内容，目录与 zh/ 一一对应
│       ├── _index.md
│       ├── posts/                          # 同名 1~5 文章目录 + _index.md
│       ├── projects/
│       └── about/
├── i18n/
│   ├── zh.yaml                             # 中文界面文案
│   └── en.yaml                             # 英文界面文案
├── layouts/
│   ├── home.html                           # 首页：最新博客文章（倒序取前 6）+ 合集预览
│   ├── home.searchjson.json                # 生成 /<lang>/search.json 搜索索引
│   ├── _default/
│   │   ├── baseof.html                     # 页面骨架（资源走 relURL / relLangURL）
│   │   ├── list.html                       # 合集页（渲染 _index.md 内容）
│   │   └── single.html                     # 文章页
│   └── _partials/
│       ├── sidebar.html                    # 侧栏，按 site.Sections 渲染，文章倒序
│       ├── comments.html                   # 评论区容器（仅 posts 文章页，配了 gitalk 才输出）
│       └── viewer-init.html                # Viewer.js 图片全屏预览
├── static/
│   ├── js/
│   │   ├── sidebar.js                      # 折叠、状态记忆、当前页高亮
│   │   ├── spa.js                          # 站内软导航
│   │   ├── search.js                       # 搜索入口（/ 或 Ctrl+K 唤起）
│   │   ├── search-worker.js                # Worker 内全文检索与打分
│   │   └── comments.js                     # Gitalk 评论区按需加载与初始化
│   └── vendor/
│       ├── viewerjs/
│       │   ├── viewer.min.js
│       │   └── viewer.min.css
│       └── gitalk/                         # Gitalk 1.8.0 评论组件（本地化，不依赖外网 CDN）
│           ├── gitalk.min.js
│           └── gitalk.min.css
├── .gitignore                              # public/、resources/、.hugo_build.lock、.DS_Store、.doubao/
├── hugo.toml                               # baseURL、双语、searchjson 输出、markup
└── README.md
```

## 关键约定

- **双语一一对应**：`content/zh/` 与 `content/en/` 下同名、同层级的目录与文件，缺一边就不完整；新增或重命名文章时两边同步操作。
- **文章是 Page Bundle**：每篇文章一个目录 `content/<lang>/posts/<序号>-<英文短名>/`，正文固定叫 `index.md`，文章配图放同目录 `images/` 下，用相对路径引用。
- **序号与 weight 一致，数字越大越新**：目录前缀 `1-` 最旧、`5-` 最新，front matter 的 `weight` 填同一个数字。三处展示统一按 `weight` 降序：
  - 首页「最新博客文章」：`layouts/home.html`，`sort $posts "Weight" "desc"` 取前 6；
  - 侧栏：`layouts/_partials/sidebar.html`，`sort $items "Weight" "desc"`；
  - 合集页：`content/<lang>/posts/_index.md` 里的手写 Markdown 表格，人工按 `5 → 4 → 3 → 2 → 1` 排列。
- **目录带序号，URL 不带序号**：每篇 front matter 里写了 `slug: "<英文短名>"`，所以访问地址仍是 `/blog/<lang>/posts/<英文短名>/`，站内互链不受目录改名影响。若想让 URL 也带序号，删掉该篇的 `slug` 行即可。
- **新增一篇文章的步骤**：
  1. 中英文各建目录 `content/<lang>/posts/<下一个序号>-<英文短名>/index.md`；
  2. front matter 填 `title`、`date`、`description`、`weight: <序号>`、`slug: "<英文短名>"`；
  3. 中英文 `posts/_index.md` 的表格顶部各加一行，序号用新序号；
  4. 如需配图，放同目录 `images/`，中英文两份都要有。
- **绝对链接前缀**：站内链接和图片路径写死 `/blog/…` 前缀（`href="/blog/…"`、`src="/blog/…"`）。换域名或改成根路径部署时，要把内容里的 `/blog/` 统一替换；模板内资源用 `relURL` / `relLangURL`，无需改动。
- **侧栏与搜索自动跟随内容**：侧栏按 `site.Sections` / 文章 front matter 渲染，搜索索引 `/zh/search.json`、`/en/search.json` 在构建时由 `home.searchjson.json` 生成，新增文章不用改模板。
- **站内搜索语言判断**：`static/js/search.js` 通过 `location.pathname.indexOf('/en/') !== -1` 识别英文页，兼容 `/blog/` 子路径。

## 本地运行

```bash
hugo server -D            # http://localhost:1313/blog/ ，带热更新
hugo --gc --minify        # 生成 public/（用 hugo.toml 里的 baseURL）
```

`baseURL` 带 `/blog/`，本地预览地址同样是 `http://localhost:1313/blog/`，直接访问 `http://localhost:1313/` 会 404。只想用根路径预览时临时覆盖：

```bash
hugo server -D --baseURL http://localhost:1313/
```

> `hugo server` 写出的 `public/` 里带的是 `localhost` 和 livereload 脚本，只是本地热更新产物，不要提交；`public/` 已在 `.gitignore` 中。想在本地看线上效果，执行 `hugo --gc --minify --baseURL "https://zh7314.github.io/blog/"` 后起一个静态服务器查看。

## 评论（Gitalk）

评论区用 **Gitalk**（基于 GitHub Issues，界面同 goravel.dev 文档：GitHub 登录、Markdown 输入/预览、表情回应）。评论内容就是仓库里对应的 Issue，不需要数据库或服务器。

- 只有 `content/<lang>/posts/` 下的文章会渲染评论区（`layouts/_default/single.html` 引入 `_partials/comments.html`），`/about`、`/projects` 等页面不显示。
- 每篇文章的 Gitalk `id` 取页面 `RelPermalink` 的 md5（避开 Gitalk 的 50 字符上限），中英文页各自独立一份评论；`language` 按站点语言自动切 `zh-CN` / `en`。
- `spa.js` 软导航替换内容后会调用 `window.__vpCommentsInit()` 重新挂载评论区。
- `[params.gitalk]` 里 `client_id` / `client_secret` 为空时，页面不输出评论区容器，不影响构建。

**启用步骤（一次性）：**

1. 仓库 `zh7314/blog` → **Settings → Features** 确认 **Issues** 已勾选。
2. 打开 GitHub **Settings → Developer settings → OAuth Apps → New OAuth App**：
   - Application name：随意，如 `zh7314-blog-gitalk`
   - Homepage URL：`https://zh7314.github.io/blog/`
   - Authorization callback URL：`https://zh7314.github.io/blog/`
3. 注册后把 **Client ID** 和 **Client secrets** 填进 `hugo.toml` 的 `[params.gitalk]`：

   ```toml
   [params.gitalk]
     owner = "zh7314"
     repo = "blog"
     admin = ["zh7314"]
     client_id = "你的 Client ID"
     client_secret = "你的 Client secrets"
     labels = "Gitalk"
     per_page = 10
     proxy = "https://cors-anywhere.azm.workers.dev/https://github.com/login/oauth/access_token"
   ```

4. 推送部署后打开任意文章页，用 `admin` 里的 GitHub 账号点「使用 GitHub 登录」授权。Gitalk 会把每页评论存成该仓库里的一条 Issue（标签 `Gitalk` + `md5(RelPermalink)`）。

**自动初始化 Issue**：`.github/workflows/gitalk-init.yml` 在每次推送到 `main` 且 `content/**/posts/**` 等有变化时运行 `.github/scripts/gitalk_init.py`，扫描所有文章页（按与模板相同的 `md5(RelPermalink)` 计算 id），用 `GITHUB_TOKEN` 自动补齐缺失的 `Gitalk` / `<id>` 标签并创建对应 Issue，已有 Issue 的文章跳过，可重复执行。也可在 Actions 页手动触发 `Init Gitalk Issues`。本地只查看计划不调用 API：

```bash
GITALK_DRY_RUN=1 python .github/scripts/gitalk_init.py
```

注意：`proxy` 是 Gitalk 登录换 token 时用的 CORS 代理，默认是 cors-anywhere 的官方 worker，第一次使用可能需要到 <https://cors-anywhere.azm.workers.dev/> 点一下启用，或换成自己部署的代理；如果经常 403/超时，优先怀疑它。`client_secret` 会随静态页面下发，这是 Gitalk 的固有设计，介意的话改用 giscus（GitHub Discussions，无需 OAuth App 和代理）。

## 发布

仓库 **Settings → Pages → Source** 选 **GitHub Actions**，推送到 `main` 即由 `.github/workflows/hugo.yaml` 构建部署：装 Hugo `0.171.1`（linux-amd64 extended）→ `hugo --gc --minify` → 上传 `public/` → `actions/deploy-pages`。

- `public/` 已在 `.gitignore`，产物不入库
- 部署用的 `baseURL` 由 `actions/configure-pages` 注入（`${{ steps.pages.outputs.base_url }}/`），与本地 `hugo.toml` 里的 `https://zh7314.github.io/blog/` 保持一致
- 也可在 Actions 页面手动触发 `workflow_dispatch`