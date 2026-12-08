# 古地图与专著 · Hugo 双语站骨架

`F:\map\map-vitepress-site` 的最小可用副本：只保留 Hugo 模板、样式、脚本与双语配置，加上两个合集作为示例页面。`public/` 图片镜像不整体复制，只取示例页引用到的图片。

- 线上地址：<https://zh7314.github.io/blog/>（仓库 `zh7314/blog`，站点挂在 `/blog/` 子路径）
- 中文 `/zh/`（默认语言），英文 `/en/`
- 条目页沿用原站的 `.html` 深链：`…/items/<条目>.html`
- 构建：Hugo extended ≥ 0.146，CI 固定 `0.171.1`
- 规模：67 个文件 / 约 3.3 MB，其中图片 25 张

## 目录结构

```text
blog/
├── .github/
│   └── workflows/
│       └── hugo.yaml                  # GitHub Pages 构建 + 部署
├── assets/
│   └── css/
│       ├── main.css                   # 原站样式，未改
│       └── blog.css                   # 补齐 h3/h4、代码块、窄屏
├── content/
│   ├── zh/                            # 中文内容（默认语言）
│   │   ├── _index.md                  # 首页
│   │   ├── nlj-jamaica/
│   │   │   ├── _index.md              # 合集页
│   │   │   └── items/                 # 5 个条目
│   │   │       ├── 1747_kidd-s-new-plan-of-the-city-of-kingston.md
│   │   │       ├── 4958_map-of-jamaica.md
│   │   │       ├── 7396_elevation-and-plan-of-an-improved-sugar-mill-by-edward-.md
│   │   │       ├── 8234_map-of-jamaica.md
│   │   │       └── 8237_west-india-islands.md
│   │   └── nb-mariel/
│   │       ├── _index.md              # 合集页
│   │       └── items/                 # 2 个条目
│   │           ├── 01_Книжные_памятники_Республики_Марий_Эл.md
│   │           └── 02_История_города_Йошкар-Ола_в_фотографиях_(краеведение).md
│   └── en/                            # 英文内容，目录与 zh/ 一一对应
│       ├── _index.md
│       ├── nlj-jamaica/               # 同名 _index.md + 同 5 个条目
│       └── nb-mariel/                 # 同名 _index.md + 同 2 个条目
├── i18n/
│   ├── zh.yaml                        # 中文界面文案
│   └── en.yaml                        # 英文界面文案
├── layouts/
│   ├── _default/
│   │   ├── baseof.html                # 页面骨架
│   │   ├── list.html                  # 首页 / 合集页
│   │   └── single.html                # 条目页
│   ├── _partials/
│   │   ├── sidebar.html               # 侧栏，按 site.Sections 服务端渲染
│   │   └── viewer-init.html           # Viewer.js 图片全屏预览
│   └── home.searchjson.json           # 生成 /<lang>/search.json 搜索索引
├── static/
│   ├── js/
│   │   ├── sidebar.js                 # 折叠、状态记忆、当前页高亮
│   │   ├── spa.js                     # 站内软导航，原样沿用
│   │   ├── search.js                  # 搜索入口
│   │   └── search-worker.js           # 检索与打分，仅改索引取数路径
│   ├── vendor/
│   │   └── viewerjs/
│   │       ├── viewer.min.js
│   │       └── viewer.min.css
│   ├── nlj-jamaica/                   # 条目图片，每目录 1 张
│   │   ├── 1747_kidd-s-new-plan-of-the-city-of-kingston/1747_kidd-s-new-plan-of-the-city-of-kingston_1.jpg
│   │   ├── 4958_map-of-jamaica/4958_map-of-jamaica_1.jpg
│   │   ├── 7396_elevation-and-plan-of-an-improved-sugar-mill-by-edward-/7396_…-_1.jpg
│   │   ├── 8234_map-of-jamaica/8234_map-of-jamaica_1.jpg
│   │   └── 8237_west-india-islands/8237_west-india-islands_1.jpg
│   ├── nb-mariel/
│   │   ├── 01_Книжные_памятники_Республики_Марий_Эл/meta.txt
│   │   └── 02_История_города_Йошкар-Ола_в_фотографиях_(краеведение)/
│   │       ├── 02_1-132.jpg … 02_1-143.jpg   # 12 张
│   │       └── meta.txt
│   └── share_same/
│       └── nb-mariel/
│           └── 01_Книжные_памятники_Республики_Марий_Эл/   # 8 张共享图
│               ├── 01_Грамматика_черемисского_языка_1775.jpg
│               ├── 01_Древние_редкие_книги_рис1.jpg … рис5.jpg
│               ├── 01_Древняя_история_о_народах_1749.jpg
│               └── 01_Сапаев_Симфониетта.jpg
├── .gitignore                         # public/、resources/、.hugo_build.lock、.DS_Store、.doubao/
├── hugo.toml                          # baseURL、双语、searchjson 输出、markup
└── README.md
```

## 关键约定

- **双语一一对应**：`content/zh/` 与 `content/en/` 下同名、同层级的目录与文件，缺一边就不完整
- **合集结构**：`<合集>/_index.md` 是合集页，`<合集>/items/*.md` 是条目页；条目的 URL 由各页 front matter 的 `url` 决定，保留 `.html` 结尾
- **图片位置**：条目图放 `static/<合集>/<条目>/`，URL 为 `/blog/<合集>/<条目>/<文件>`；被多个条目复用的图放 `static/share_same/<合集>/`
- **绝对链接前缀**：页面内已写死 `/blog/…` 前缀（`href="/blog/…"`、图片 `/blog/…`）。换域名或改成根路径部署时，要把内容里的 `/blog/` 统一替换
- **侧栏与搜索自动跟随内容**：新增合集不需要改模板，侧栏按 `site.Sections` 渲染，搜索索引在构建时生成

## 本地运行

```bash
hugo server -D            # http://localhost:1313/blog/
hugo --gc --minify        # 生成 public/
```

`baseURL` 带 `/blog/`，本地预览地址同样是 `http://localhost:1313/blog/`，直接访问 `http://localhost:1313/` 会 404。只想用根路径预览时临时覆盖：

```bash
hugo server -D --baseURL http://localhost:1313/
```

## 发布

仓库 **Settings → Pages → Source** 选 **GitHub Actions**，推送到 `main` 即由 `.github/workflows/hugo.yaml` 构建部署：装 Hugo `0.171.1`（linux-amd64 extended）→ `hugo --gc --minify` → 上传 `public/` → `actions/deploy-pages`。

- `public/` 已在 `.gitignore`，产物不入库
- 部署用的 `baseURL` 由 `actions/configure-pages` 注入（`${{ steps.pages.outputs.base_url }}/`），与本地 `hugo.toml` 里的 `https://zh7314.github.io/blog/` 保持一致
- 也可在 Actions 页面手动触发 `workflow_dispatch`
