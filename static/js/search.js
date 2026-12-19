/* 站内搜索 UI：/ 或 Ctrl+K 唤起，Worker 内建索引，本地检索 */
(function () {
  var openBtn = document.getElementById('search-open');
  var modal = document.getElementById('search-modal');
  if (!openBtn || !modal) return;

  var lang = location.pathname.indexOf('/en/') !== -1 ? 'en' : 'zh';
  var isEn = lang === 'en';
  var T = isEn
    ? { placeholder: 'Search full text', loading: 'Building index…', noRes: 'No results for', count: 'results', hint: '↑↓ to navigate · Enter to open · Esc to close' }
    : { placeholder: '搜索全文', loading: '正在建立索引…', noRes: '未找到结果', count: '条结果', hint: '↑↓ 选择 · Enter 打开 · Esc 关闭' };

  var input = modal.querySelector('.search-input');
  var listEl = modal.querySelector('.search-results');
  var statusEl = modal.querySelector('.search-status');
  var hintEl = modal.querySelector('.search-hint');
  input.placeholder = T.placeholder;
  hintEl.textContent = T.hint;

  var worker = null;
  var ready = false;
  var seq = 0;
  var curIdx = -1;
  var timer = null;
  var lastResults = [];

  function ensureWorker() {
    if (worker) return;
    worker = new Worker(window.__vpWorker || '/js/search-worker.js');
    worker.onmessage = function (e) {
      var d = e.data;
      if (d.type === 'ready') {
        ready = true;
        statusEl.textContent = '';
        statusEl.classList.remove('busy');
        if (input.value.trim()) runSearch(input.value);
      } else if (d.type === 'error') {
        statusEl.textContent = (isEn ? 'Index failed: ' : '索引加载失败：') + d.msg;
        statusEl.classList.remove('busy');
      } else if (d.type === 'results') {
        if (d.seq !== seq) return;
        render(d);
      }
    };
    worker.postMessage({ cmd: 'load', lang: lang, base: window.__vpBase || '/' });
    statusEl.textContent = T.loading;
    statusEl.classList.add('busy');
  }

  function esc(s) {
    return String(s || '').replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function render(d) {
    lastResults = d.results || [];
    curIdx = lastResults.length ? 0 : -1;
    if (!d.total) {
      statusEl.textContent = T.noRes + (isEn ? ' " ' + d.q + ' "' : '「' + d.q + '」');
      listEl.innerHTML = '';
      return;
    }
    statusEl.textContent = d.total + ' ' + T.count;
    var html = lastResults.map(function (r, i) {
      var path = r.url.replace(/^\/[a-z]{2}\//, '');
      return '<a class="sr-item' + (i === 0 ? ' sel' : '') + '" href="' + esc(r.url) + '" data-i="' + i + '">' +
        '<span class="sr-title">' + esc(r.title) + '</span>' +
        '<span class="sr-path">' + esc(path) + '</span>' +
        '<span class="sr-snip">' + esc(r.text || '') + '</span></a>';
    }).join('');
    listEl.innerHTML = html;
    listEl.scrollTop = 0;
  }

  function runSearch(q) {
    if (!ready) { pendingQ = q; return; }
    seq++;
    worker.postMessage({ cmd: 'search', q: q, seq: seq });
  }
  var pendingQ = '';

  function openModal() {
    modal.hidden = false;
    document.body.classList.add('search-on');
    ensureWorker();
    input.focus();
    input.select();
  }

  function closeModal() {
    modal.hidden = true;
    document.body.classList.remove('search-on');
  }

  openBtn.addEventListener('click', openModal);
  modal.addEventListener('click', function (e) {
    if (e.target === modal) closeModal();
  });

  input.addEventListener('input', function () {
    var q = input.value;
    clearTimeout(timer);
    if (!q.trim()) { statusEl.textContent = ''; listEl.innerHTML = ''; return; }
    timer = setTimeout(function () { runSearch(q); }, 220);
  });

  modal.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closeModal(); return; }
    var items = listEl.querySelectorAll('.sr-item');
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!items.length) return;
      curIdx = e.key === 'ArrowDown'
        ? Math.min(items.length - 1, curIdx + 1)
        : Math.max(0, curIdx - 1);
      items.forEach(function (el, i) { el.classList.toggle('sel', i === curIdx); });
      var el = items[curIdx];
      if (el) {
        var top = el.offsetTop - listEl.clientHeight / 2 + el.clientHeight / 2;
        listEl.scrollTop = Math.max(0, top);
      }
      return;
    }
    if (e.key === 'Enter') {
      if (items[curIdx]) { e.preventDefault(); location.href = items[curIdx].getAttribute('href'); }
    }
  });

  document.addEventListener('keydown', function (e) {
    var isTyping = /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) || document.activeElement.isContentEditable;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault(); openModal(); return;
    }
    if (e.key === '/' && !isTyping && modal.hidden) {
      e.preventDefault(); openModal();
    }
  });
})();
