/* 全站统一下拉框（桌面端）：保留原生 select，拦截点击后用统一样式的浮层菜单展示选项 */
(function () {
  'use strict';
  if (window.__coffeeSelectSkin) return;
  window.__coffeeSelectSkin = true;

  var doc = document;
  var openSel = null;
  var menu = null;
  var listEl = null;
  var activeRow = -1;
  var optRows = [];

  // 触屏设备（手机 / 平板）：保留系统原生选择器（体验更稳），仅靠 CSS 统一外观
  var touchOnly = false;
  try {
    touchOnly = window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  } catch (e) {}
  if (touchOnly) return;

  function eligible(sel) {
    if (!sel || sel.tagName !== 'SELECT') return false;
    if (sel.multiple || sel.size > 1) return false;
    if (sel.hasAttribute('data-ss-raw')) return false;
    if (sel.closest && sel.closest('.ss')) return false;
    if (sel.disabled) return false;
    return true;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function ensureMenu() {
    if (menu && menu.isConnected) return menu;
    menu = doc.createElement('div');
    menu.className = 'ss-menu ss-menu-select';
    menu.hidden = true;
    menu.innerHTML = '<div class="ss-list" role="listbox"></div>';
    doc.body.appendChild(menu);
    listEl = menu.querySelector('.ss-list');
    listEl.addEventListener('mousedown', function (e) {
      e.preventDefault();
      var row = e.target.closest ? e.target.closest('.ss-opt') : null;
      if (row && row.dataset.idx !== undefined) choose(Number(row.dataset.idx));
    });
    return menu;
  }

  function render(sel) {
    var html = '';
    var lastGroup = null;
    optRows = [];
    var opts = sel.options;
    if (!opts.length) {
      listEl.innerHTML = '<div class="ss-empty">暂无可选项</div>';
      activeRow = -1;
      return;
    }
    for (var i = 0; i < opts.length; i++) {
      var o = opts[i];
      var group = o.parentElement && o.parentElement.tagName === 'OPTGROUP' ? o.parentElement.label : null;
      if (group !== null && group !== lastGroup) {
        html += '<div class="ss-group">' + escapeHtml(group) + '</div>';
        lastGroup = group;
      } else if (group === null) {
        lastGroup = null;
      }
      var cls = 'ss-opt' + (o.selected ? ' selected' : '') + (o.disabled ? ' disabled' : '');
      html += '<div class="' + cls + '" data-idx="' + i + '" role="option">' + escapeHtml(o.textContent || o.label || ' ') + '</div>';
      optRows.push(i);
    }
    listEl.innerHTML = html;
    activeRow = optRows.indexOf(sel.selectedIndex);
    if (activeRow < 0) activeRow = 0;
    highlight();
  }

  function highlight() {
    if (!listEl) return;
    var rows = listEl.querySelectorAll('.ss-opt');
    for (var i = 0; i < rows.length; i++) rows[i].classList.toggle('active', i === activeRow);
    var cur = listEl.querySelector('.ss-opt.active');
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
  }

  function position() {
    if (!openSel || !menu || menu.hidden) return;
    var r = openSel.getBoundingClientRect();
    var width = Math.max(r.width, 140);
    menu.style.width = width + 'px';
    menu.style.left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) + 'px';
    var spaceBelow = window.innerHeight - r.bottom - 8;
    if (spaceBelow < 180 && r.top > spaceBelow) {
      menu.style.top = 'auto';
      menu.style.bottom = (window.innerHeight - r.top + 4) + 'px';
      menu.style.maxHeight = Math.min(320, Math.max(120, r.top - 8)) + 'px';
    } else {
      menu.style.bottom = 'auto';
      menu.style.top = (r.bottom + 4) + 'px';
      menu.style.maxHeight = Math.min(320, Math.max(120, spaceBelow)) + 'px';
    }
  }

  function open(sel) {
    if (!eligible(sel)) return;
    close();
    ensureMenu();
    openSel = sel;
    render(sel);
    menu.hidden = false;
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    try { sel.focus({ preventScroll: true }); } catch (e) { try { sel.focus(); } catch (e2) {} }
  }

  function close() {
    if (!openSel && (!menu || menu.hidden)) return;
    openSel = null;
    if (menu) menu.hidden = true;
    window.removeEventListener('resize', position);
    window.removeEventListener('scroll', position, true);
  }

  function choose(idx) {
    var sel = openSel;
    if (!sel || idx < 0 || idx >= sel.options.length) return;
    var opt = sel.options[idx];
    if (opt.disabled) return;
    close();
    if (sel.selectedIndex !== idx) {
      sel.selectedIndex = idx;
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  // 鼠标 / 触摸按下：拦截原生弹窗，改为打开统一样式菜单
  doc.addEventListener('pointerdown', function (e) {
    var t = e.target;
    if (openSel && menu && menu.contains(t)) return;
    var sel = t && t.closest ? t.closest('select') : null;
    if (sel) {
      if (!eligible(sel)) return;
      e.preventDefault();
      if (openSel === sel) close(); else open(sel);
      return;
    }
    if (openSel) close();
  }, true);

  // 兜底：阻止部分浏览器的原生下拉弹出
  doc.addEventListener('mousedown', function (e) {
    var sel = e.target && e.target.closest ? e.target.closest('select') : null;
    if (sel && eligible(sel)) e.preventDefault();
  }, true);

  // 键盘操作
  doc.addEventListener('keydown', function (e) {
    var sel = null;
    if (openSel) {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key === 'Tab') { close(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        var usable = [];
        for (var i = 0; i < openSel.options.length; i++) if (!openSel.options[i].disabled) usable.push(i);
        if (!usable.length) return;
        var curPos = usable.indexOf(optRows[activeRow]);
        if (curPos < 0) curPos = 0;
        curPos = (curPos + (e.key === 'ArrowDown' ? 1 : -1) + usable.length) % usable.length;
        activeRow = optRows.indexOf(usable[curPos]);
        highlight();
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (optRows[activeRow] !== undefined) choose(optRows[activeRow]);
        return;
      }
      return;
    }
    sel = e.target && e.target.closest ? e.target.closest('select') : null;
    if (sel && eligible(sel) && (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      open(sel);
    }
  }, true);

  // 原生 select 被页面脚本改变值时无事件，无需处理：菜单每次打开都会实时读取 options
  doc.addEventListener('focusin', function (e) {
    if (openSel && e.target !== openSel && !(menu && menu.contains(e.target))) close();
  }, true);
})();
