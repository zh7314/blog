/* 站内搜索（Worker）：Intl.Segmenter 分词 + 整串命中加权打分，本地即时检索
 *
 * 与原站 VitePress/MiniSearch 的差异（有意为之）：
 * - 不预建 MiniSearch 倒排索引：本站 43,863 页/语言，索引 JSON 38 MB、浏览器建索引约 11 s，
 *   首屏体验不可接受；改为下发文档集（16–20 MB，gzip 2.1 MB），查询时线性扫描打分（数十毫秒）。
 * - 分词函数与 .vitepress/config/search.ts 的 segmentWords 完全一致，保证中文切词口径不变。
 * - 排序策略：整串命中标题 > 整串命中摘要 > 查询词全部落在标题内 > 部分词命中，避免中文单字
 *   高频命中把无关结果顶到前面（原 MiniSearch 的 fuzzy/OR 分支正是该问题的来源）。
 */
var docs = null;
var loading = null;

var segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });
function segmentWords(text) {
  var words = [];
  var it = segmenter.segment(text);
  for (var part of it) {
    if (part.isWordLike) words.push(part.segment.toLowerCase());
  }
  return words;
}

function loadDocs(lang, base) {
  if (loading) return loading;
  var t0 = performance.now();
  loading = fetch((base || '/') + 'search.json')
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function (data) {
      docs = data.map(function (d) {
        return { t: d.title || '', u: d.url, x: d.text || '', tl: (d.title || '').toLowerCase(), xl: (d.text || '').toLowerCase() };
      });
      self.postMessage({ type: 'ready', docs: docs.length, ms: Math.round(performance.now() - t0) });
      return docs;
    })
    .catch(function (err) {
      loading = null;
      self.postMessage({ type: 'error', msg: String((err && err.message) || err) });
      throw err;
    });
  return loading;
}

function search(q) {
  var ql = q.toLowerCase();
  // 短中文查询（≤3 字且无空格/拉丁字母）只做整串子串匹配：
  // Intl.Segmenter 会把「极地」这类词拆成单字，单字命中会引入上万条噪声结果。
  var useTokens = ql.length >= 4 || /\s/.test(ql) || /[a-z]/i.test(ql);
  var tokens = useTokens ? Array.from(new Set(segmentWords(q))).filter(function (t) { return t.length > 0; }) : [];
  if (useTokens && !tokens.length) tokens = [ql];
  var nTok = tokens.length;
  var hits = [];

  for (var i = 0; i < docs.length; i++) {
    var d = docs[i];
    var s = 0;

    // 1) 整串命中：标题最高优先，越靠前越高
    var pt = d.tl.indexOf(ql);
    if (pt >= 0) {
      s = 1200 + (pt === 0 ? 300 : Math.max(0, 200 - pt * 4));
    } else {
      var px = d.xl.indexOf(ql);
      if (px >= 0) s = 500 + Math.max(0, 120 - px * 0.2);
    }

    // 2) 分词命中（仅长/多词查询）：要求全部词落在标题，或全部落在正文
    if (!s && useTokens) {
      var tn = 0, xn = 0;
      for (var k = 0; k < nTok; k++) {
        if (d.tl.indexOf(tokens[k]) >= 0) tn++;
        else if (d.xl.indexOf(tokens[k]) >= 0) xn++;
      }
      if (tn === nTok) s = 320;
      else if (tn > 0) s = 60 * tn;
      else if (xn === nTok) s = 130;
    }

    // 3) 精确度微调：标题越短越可能是条目页
    if (s > 0) {
      if (d.tl === ql) s += 400;
      s += Math.min(40, 4000 / (d.t.length + 20));
      hits.push({ i: i, s: s });
    }
  }

  hits.sort(function (a, b) { return b.s - a.s; });
  return hits;
}

self.onmessage = function (e) {
  var d = e.data || {};
  if (d.cmd === 'load') {
    loadDocs(d.lang, d.base);
    return;
  }
  if (d.cmd !== 'search') return;
  var q = (d.q || '').trim();
  if (!docs || !q) {
    self.postMessage({ type: 'results', seq: d.seq, q: q, results: [], total: 0, pending: !docs });
    return;
  }
  var t0 = performance.now();
  var hits = search(q);
  var out = hits.slice(0, 24).map(function (h) {
    var doc = docs[h.i];
    return { title: doc.t, url: doc.u, text: doc.x.slice(0, 110), score: Math.round(h.s) };
  });
  self.postMessage({
    type: 'results', seq: d.seq, q: q, results: out, total: hits.length,
    ms: Math.round(performance.now() - t0)
  });
};
