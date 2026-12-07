---
title: "Ancient Maps & Monographs"
---

# Ancient Maps & Monographs — local mirror

This is the Hugo skeleton of `map-vitepress-site`: templates, styles, sidebar, search and image viewer all come from the original site. Only two collections from `en/` and `zh/` are kept as samples; the `public/` mirror is not copied wholesale.

## Collections included

| Collection | Items | Images |
| --- | ---: | ---: |
| [National Library of Jamaica – Historical Maps](/blog/en/nlj-jamaica/) | 5 | 5 |
| [Mari El National Library Rare Books & Photos](/blog/en/nb-mariel/) | 2 | 20 |

## What the skeleton covers

- Top navigation, left directory tree, item tables, item pages with image walls (Viewer.js full-screen preview)
- Per-language search index, opened with `Ctrl K` or `/`
- Every page has a counterpart in the other language, switchable in the top-right corner
- Same deep-link shape as the original: item pages live at `…/items/<item>.html`

> The 88k pages and the `public/` image mirror of the original site are not in this repository. To rebuild the whole site, put `zh/`, `en/` and `public/` next to `hugo-site/` and build.
