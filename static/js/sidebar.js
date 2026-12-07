/* 侧边栏：折叠展开 + 状态记忆 + 当前页高亮 + 移动端抽屉
   与参考站 hugo-site/static/js/sidebar.js 同一套 DOM 与交互；
   区别是导航由 Hugo 模板直接渲染，不再按需拉取 /data/sidebar-*.json 分片。 */
(function () {
  var host = document.getElementById('sb-list');
  if (!host) return;

  var key = 'sb-open-' + (document.documentElement.lang || 'zh');
  var open = {};
  try { open = JSON.parse(localStorage.getItem(key) || '{}'); } catch (e) { open = {}; }
  function save() { try { localStorage.setItem(key, JSON.stringify(open)); } catch (e) {} }

  function setExpanded(group, box, btn, on) {
    box.hidden = !on;
    group.classList.toggle('expanded', on);
    btn.setAttribute('aria-expanded', on ? 'true' : 'false');
  }

  var groups = Array.prototype.slice.call(host.querySelectorAll('.sb-group'));
  groups.forEach(function (g, i) {
    var btn = g.querySelector('[data-sb-group]');
    var box = g.querySelector('.sb-group-box');
    if (!btn || !box) return;
    if (typeof open[i] === 'boolean') setExpanded(g, box, btn, open[i]);
    else open[i] = !box.hidden;
    btn.addEventListener('click', function () {
      var now = box.hidden;
      setExpanded(g, box, btn, now);
      open[i] = now;
      save();
    });
  });

  function scrollToActive(a) {
    var sb = document.getElementById('vp-sidebar');
    if (!sb) return;
    var r = a.getBoundingClientRect(), s = sb.getBoundingClientRect();
    if (r.top < s.top + 40 || r.bottom > s.bottom - 20) {
      sb.scrollTop += r.top - s.top - s.height / 2;
    }
  }

  // 供 spa.js 在局部刷新后调用：重排高亮并展开当前页所在分组
  window.__sbSetActive = function (path) {
    var active = null;
    Array.prototype.forEach.call(host.querySelectorAll('a.sb-link'), function (a) {
      var same = false;
      try { same = decodeURI(new URL(a.href, location.origin).pathname) === decodeURI(path || location.pathname); } catch (e) {}
      a.classList.toggle('active', same);
      if (same) active = a;
    });
    if (!active) return;
    var box = active.closest('.sb-group-box');
    if (box) {
      var g = box.closest('.sb-group');
      var btn = g && g.querySelector('[data-sb-group]');
      if (g && btn && box.hidden) {
        setExpanded(g, box, btn, true);
        open[groups.indexOf(g)] = true;
        save();
      }
    }
    scrollToActive(active);
  };

  var activeNow = host.querySelector('a.sb-link.active');
  if (activeNow) setTimeout(function () { scrollToActive(activeNow); }, 0);

  // 移动端抽屉
  var toggle = document.getElementById('sb-toggle');
  if (toggle) {
    toggle.addEventListener('click', function () {
      document.body.classList.toggle('sb-open');
    });
    document.addEventListener('click', function (e) {
      if (window.innerWidth <= 767 && document.body.classList.contains('sb-open') &&
          !e.target.closest('#vp-sidebar') && !e.target.closest('#sb-toggle')) {
        document.body.classList.remove('sb-open');
      }
    });
  }
})();
