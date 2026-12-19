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
│   └── workflows/
│       └── hugo.yaml                       # GitHub Pages 构建 + 部署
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
│       └── viewer-init.html                # Viewer.js 图片全屏预览
├── static/
│   ├── js/
│   │   ├── sidebar.js                      # 折叠、状态记忆、当前页高亮
│   │   ├── spa.js                          # 站内软导航
│   │   ├── search.js                       # 搜索入口（/ 或 Ctrl+K 唤起）
│   │   └── search-worker.js                # Worker 内全文检索与打分
│   └── vendor/
│       └── viewerjs/
│           ├── viewer.min.js
│           └── viewer.min.css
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

## 发布

仓库 **Settings → Pages → Source** 选 **GitHub Actions**，推送到 `main` 即由 `.github/workflows/hugo.yaml` 构建部署：装 Hugo `0.171.1`（linux-amd64 extended）→ `hugo --gc --minify` → 上传 `public/` → `actions/deploy-pages`。

- `public/` 已在 `.gitignore`，产物不入库
- 部署用的 `baseURL` 由 `actions/configure-pages` 注入（`${{ steps.pages.outputs.base_url }}/`），与本地 `hugo.toml` 里的 `https://zh7314.github.io/blog/` 保持一致
- 也可在 Actions 页面手动触发 `workflow_dispatch`