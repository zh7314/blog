#!/usr/bin/env python3
"""为每篇文章预建 Gitalk 对应的 GitHub Issue。

Gitalk 用「labels = [Gitalk, md5(页面 pathname)]」来匹配每页的 Issue，
这里按同样的规则扫描 content/<lang>/posts/<目录>/index.md，缺哪篇建哪篇：
  - 已有同标签 Issue（含已关闭）则跳过，可重复执行
  - 用 GitHub Actions 自带的 GITHUB_TOKEN 调 REST API
  - 设置 GITALK_DRY_RUN=1 只打印计划，不发请求
"""
import hashlib
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
API = os.environ.get("GITHUB_API_URL", "https://api.github.com")
REPO = os.environ.get("GITHUB_REPOSITORY", "")
TOKEN = os.environ.get("GITHUB_TOKEN", "")
LABEL = os.environ.get("GITALK_LABEL", "Gitalk")
DRY = os.environ.get("GITALK_DRY_RUN") == "1"


def read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8-sig")


def base_path() -> str:
    """从 hugo.toml 的 baseURL 取站点子路径，如 https://x.github.io/blog/ -> /blog"""
    m = re.search(r'(?m)^\s*baseURL\s*=\s*["\']([^"\']+)["\']', read_text(ROOT / "hugo.toml"))
    if not m:
        return ""
    return urllib.parse.urlparse(m.group(1)).path.rstrip("/")


def parse_front_matter(text: str) -> dict:
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n", text, re.S)
    fm = {}
    if not m:
        return fm
    for line in m.group(1).splitlines():
        kv = re.match(r"^\s*([A-Za-z_][\w-]*)\s*:\s*(.*?)\s*$", line)
        if not kv:
            continue
        key, val = kv.group(1), kv.group(2)
        if len(val) >= 2 and val[0] == val[-1] and val[0] in "\"'":
            val = val[1:-1]
        fm[key] = val
    return fm


def collect_pages():
    bp = base_path()
    pages = []
    for lang_dir in sorted((ROOT / "content").iterdir()):
        posts = lang_dir / "posts"
        if not lang_dir.is_dir() or not posts.is_dir():
            continue
        lang = lang_dir.name
        for page_dir in sorted(posts.iterdir()):
            index = page_dir / "index.md"
            if not page_dir.is_dir() or not index.is_file() or page_dir.name.startswith("_"):
                continue
            fm = parse_front_matter(read_text(index))
            if str(fm.get("draft", "")).lower() == "true":
                continue
            slug = fm.get("slug") or page_dir.name
            # 与 Hugo RelPermalink 一致：带 /blog 子路径、语言前缀、结尾斜杠，非 ASCII 做百分号编码
            rel = urllib.parse.quote(f"{bp}/{lang}/posts/{slug}/", safe="/-._~")
            gid = hashlib.md5(rel.encode("utf-8")).hexdigest()
            pages.append({
                "rel": rel,
                "id": gid,
                "title": fm.get("title") or slug,
                "description": fm.get("description", ""),
            })
    return pages


def request(method: str, path: str, payload=None, ok=(200, 201)):
    url = path if path.startswith("http") else f"{API}{path}"
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Authorization", f"Bearer {TOKEN}")
    req.add_header("Accept", "application/vnd.github+json")
    req.add_header("X-GitHub-Api-Version", "2022-11-28")
    req.add_header("User-Agent", "gitalk-init")
    if data is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            body = resp.read().decode("utf-8")
            return resp.status, json.loads(body) if body else None
    except urllib.error.HTTPError as e:
        if e.code in ok:
            return e.code, None
        detail = e.read().decode("utf-8", "replace")
        raise RuntimeError(f"{method} {path} -> HTTP {e.code}: {detail}") from None


def ensure_label(name: str, color: str):
    status, _ = request("POST", f"/repos/{REPO}/labels",
                        {"name": name, "color": color, "description": "Gitalk comments"},
                        ok=(201, 422))
    return status == 201


def has_issue(gid: str) -> bool:
    q = urllib.parse.urlencode({"labels": f"{LABEL},{gid}", "state": "all", "per_page": 100})
    _, items = request("GET", f"/repos/{REPO}/issues?{q}")
    return any("pull_request" not in it for it in (items or []))


def main() -> int:
    pages = collect_pages()
    if not pages:
        print("no article found under content/<lang>/posts/")
        return 0
    if not DRY and (not REPO or not TOKEN):
        print("GITHUB_REPOSITORY / GITHUB_TOKEN is required (or set GITALK_DRY_RUN=1)", file=sys.stderr)
        return 1

    print(f"found {len(pages)} article pages (site base path: {base_path() or '/'})")
    if not DRY:
        # 公共标签存在即可；每篇的 id 标签在下面按需创建
        ensure_label(LABEL, "1d76db")

    created = skipped = 0
    for p in pages:
        page_url = p["rel"]
        if DRY:
            print(f"[dry-run] {p['id']}  {page_url}  {p['title']}")
            continue
        if has_issue(p["id"]):
            print(f"[skip]  {p['id']}  {page_url}  {p['title']}")
            skipped += 1
            continue
        ensure_label(p["id"], "ededed")
        body = (p["description"] + "\n\n" if p["description"] else "") + \
               f"页面：`{p['rel']}`\n\n> 本 Issue 由 Gitalk 自动初始化，用于存放该页评论，请勿删除或改动标签。"
        request("POST", f"/repos/{REPO}/issues",
                {"title": p["title"], "body": body, "labels": [LABEL, p["id"]]})
        print(f"[new]   {p['id']}  {page_url}  {p['title']}")
        created += 1

    print(f"done: created={created} skipped={skipped}" if not DRY else f"dry-run: {len(pages)} pages")
    return 0


if __name__ == "__main__":
    sys.exit(main())