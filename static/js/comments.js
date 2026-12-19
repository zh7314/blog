/* Gitalk 评论区（基于 GitHub Issues，样式同 goravel.dev）
   - 资源按需从本地 vendor/gitalk 加载，容器由 layouts/_partials/comments.html 输出
   - 兼容 spa.js 软导航：内容替换后调用 window.__vpCommentsInit()
   - hugo.toml 里 [params.gitalk] 填了 client_id / client_secret 才启用 */
(function () {
  function loadCss(href) {
    if (!href) return;
    if (document.querySelector('link[data-gitalk-css]')) return;
    var l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = href;
    l.setAttribute('data-gitalk-css', '1');
    document.head.appendChild(l);
  }

  var jsLoading = false;
  var jsQueue = [];

  function loadJs(src, done) {
    if (window.Gitalk) { done(); return; }
    if (jsLoading) { jsQueue.push(done); return; }
    jsLoading = true;
    jsQueue.push(done);
    var s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = function () {
      jsLoading = false;
      var q = jsQueue; jsQueue = [];
      for (var i = 0; i < q.length; i++) { try { q[i](); } catch (e) {} }
    };
    s.onerror = function () { jsLoading = false; jsQueue = []; };
    document.head.appendChild(s);
  }

  function init() {
    var el = document.getElementById('gitalk-container');
    if (!el || el.getAttribute('data-gitalk-ready')) return;
    var cfg = window.__vpGitalk || {};
    if (!cfg.client_id || !cfg.client_secret || !cfg.repo || !cfg.owner) return;
    el.setAttribute('data-gitalk-ready', '1');
    loadCss(el.getAttribute('data-css'));
    loadJs(el.getAttribute('data-js'), function () {
      var admin = cfg.admin;
      if (!admin || !admin.length) admin = [cfg.owner];
      var opts = {
        clientID: cfg.client_id,
        clientSecret: cfg.client_secret,
        repo: cfg.repo,
        owner: cfg.owner,
        admin: admin,
        id: el.getAttribute('data-id'),
        language: el.getAttribute('data-lang') || 'zh-CN',
        labels: [cfg.labels || 'Gitalk'],
        perPage: cfg.per_page || 10,
        distractionFreeMode: false
      };
      if (cfg.proxy) opts.proxy = cfg.proxy;
      try {
        var gitalk = new window.Gitalk(opts);
        gitalk.render('gitalk-container');
      } catch (e) {
        el.removeAttribute('data-gitalk-ready');
        if (window.console) console.error('[gitalk]', e);
      }
    });
  }

  window.__vpCommentsInit = init;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();