/* 侧边栏局部刷新（SPA 式）：点击左侧链接只替换右侧 .vp-doc 内容，整页不重载
   - 保留地址栏（history.pushState）、标题、浏览器前进/后退（popstate）
   - 替换后重新初始化 Viewer.js 与侧边栏高亮
   - 任何失败（非 200 / 解析不到 main）自动退回整页跳转 */
(function () {
  var main = document.querySelector('.vp-doc');
  if (!main) return;
  if (!window.fetch || !window.history || !window.history.pushState || !window.DOMParser) return;

  var busy = false;

  function sameOrigin(url) {
    try { return new URL(url, location.href).origin === location.origin; } catch (e) { return false; }
  }

  function swap(html, url) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var nmain = doc.querySelector('.vp-doc');
    if (!nmain) return false;
    main.innerHTML = nmain.innerHTML;
    if (doc.title) document.title = doc.title;
    document.body.classList.toggle('vp-home', doc.body.classList.contains('vp-home'));
    window.scrollTo(0, 0);
    if (typeof window.__vpViewerInit === 'function') window.__vpViewerInit();
    if (typeof window.__vpCommentsInit === 'function') window.__vpCommentsInit();
    if (typeof window.__sbSetActive === 'function') {
      try { window.__sbSetActive(new URL(url, location.href).pathname); } catch (e) {}
    }
    return true;
  }

  function load(url, push) {
    if (busy) return;
    busy = true;
    main.classList.add('spa-loading');
    fetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'spa' } })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      })
      .then(function (html) {
        if (!swap(html, url)) throw new Error('no .vp-doc');
        if (push) history.pushState({ spa: 1 }, '', url);
      })
      .catch(function () { location.href = url; })
      .then(function () {
        busy = false;
        main.classList.remove('spa-loading');
      });
  }

  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest ? e.target.closest('#vp-sidebar a[href]') : null;
    if (!a) return;
    if (a.target && a.target !== '_self') return;
    var href = a.getAttribute('href');
    if (!href || href.charAt(0) === '#') return;
    if (!sameOrigin(a.href)) return;
    e.preventDefault();
    load(a.href, true);
  });

  window.addEventListener('popstate', function () {
    load(location.href, false);
  });
})();
