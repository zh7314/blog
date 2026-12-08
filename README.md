# map-vitepress-site 骨架（Hugo 双语站）111

`F:\map\map-vitepress-site` 的最小可用副本：**只保留骨架**——Hugo 模板、样式、脚本、双语配置，加上 `zh/`、`en/` 里两个合集作为示例页面；`public/` 图片镜像不整体复制，只取示例页引用到的图片。

- 中文：`/zh/`，英文：`/en/`
- 条目页沿用原站深链：`…/items/<条目>.html`
- 构建：Hugo extended 0.146+（当前 0.171.1）

## 从原站搬了什么

| 位置 | 来源 | 说明 |
| --- | --- | --- |
| `assets/css/main.css` | `hugo-site/assets/css/main.css` | 原样式，未改 |
| `layouts/_default/{baseof,single,list}.html` | `hugo-site/layouts/` | 结构一致，资源路径改 `relURL` |
| `layouts/_partials/viewer-init.html` | `hugo-site/layouts/partials/` | 图片全屏预览 |
| `static/js/{spa,search,search-worker}.js` | `hugo-site/static/js/` | `spa.js` 原样；搜索只改索引取数路径 |
| `static/vendor/viewerjs/` | `hugo-site/static/vendor/` | Viewer.js |
| `content/{zh,en}/nlj-jamaica/`、`nb-mariel/` | `zh/`、`en/` 同名目录 | 7 个条目 + 2 个合集页 |
| `static/{nlj-jamaica,nb-mariel}/`、`static/share_same/nb-mariel/` | `public/` 同名目录 | 示例页用到的 25 张图（含共享目录 `share_same`） |

**没有搬**：`public/` 其余内容、`static/data/` 下的侧栏分片与 60 MB 搜索索引、`bin/hugo.exe`、`tools/`、多份 `hugo_*.toml`、各页 `url` 之外的构建脚本。

## 针对本仓库做的三处适配

1. **侧栏改成服务端渲染**。原站 8.8 万页，靠 `static/data/sidebar-*.json` 分片按需加载；这里页面很少，直接由 `layouts/_partials/sidebar.html` 按 `site.Sections` 渲染合集与条目，`static/js/sidebar.js` 保留折叠、状态记忆、当前页高亮。
2. **搜索索引构建时生成**。`hugo.toml` 里给首页加了 `searchjson` 输出，产出 `/zh/search.json`、`/en/search.json`；`search-worker.js` 只改了一行取数路径，检索逻辑与打分完全沿用原站。
3. **站点挂在 `/blog/` 子路径**。所有页面内的绝对链接已加 `/blog` 前缀（`href="/blog/…"`、图片 `/blog/nlj-jamaica/…`）；换域名或根路径部署时，需要把内容里的 `/blog/` 前缀统一替换掉。

## 目录结构

```text
content/
  zh/  en/                 # 双语内容，页面一一对应
    _index.md              # 首页
    nlj-jamaica/           # 合集：_index.md + items/*.md
    nb-mariel/
assets/css/{main,blog}.css # main.css 原样；blog.css 只补 h3/h4、代码、窄屏
layouts/
  _default/{baseof,single,list}.html
  _partials/{sidebar,viewer-init}.html
  home.searchjson.json     # 生成 /<lang>/search.json
static/
  js/{sidebar,spa,search,search-worker}.js
  vendor/viewerjs/
  nlj-jamaica/  nb-mariel/ # 示例页用到的图片
i18n/{zh,en}.yaml
hugo.toml
```

## 本地运行

```bash
hugo server -D            # http://localhost:1313/blog/
hugo --gc --minify        # 生成 public/
```

`baseURL` 带 `/blog/`，本地预览地址同样是 `http://localhost:1313/blog/`。

## 加一个合集

1. 从原站复制目录：`F:\map\map-vitepress-site\zh\<合集>` → `content/zh/<合集>`，`en` 同理；
2. 复制图片：`F:\map\map-vitepress-site\public\<合集>` → `static/<合集>`；若页面引用 `/share_same/<合集>/…`，同步复制 `public/share_same/<合集>`；
3. 页面里的绝对链接补 `/blog` 前缀（`href="/` → `href="/blog/`，`](/` → `](/blog/`）。

侧栏和搜索会自动带上新内容，不需要改模板。

## 发布

仓库 **Settings → Pages → Source** 选 **GitHub Actions**，推送 `main` 即由 `.github/workflows/hugo.yaml` 构建部署。`public/` 已在 `.gitignore`。
