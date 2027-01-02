/* 每日出入库 · 页面交互 */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const pad = n => String(n).padStart(2, '0');
  const dateLocal = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const money = n => `¥${(Number(n) || 0).toFixed(2)}`;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const state = {
    records: [],
    materials: [],
    products: [],
    inventory: [],
    pending: [],
    pendingFailed: [],
    formInventoryId: '',
    formSelect: null,
    editingId: null,
    lastAddedIds: [],
  };

  /* ---------- 语音识别文本规整：中文数字转阿拉伯数字、中文标点转空格 ---------- */
  function cnIntToNumber(str) {
    const d = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    let total = 0, num = 0;
    for (const ch of str) {
      if (ch in d) num = d[ch];
      else if (ch === '十') { total += (num || 1) * 10; num = 0; }
      else if (ch === '百') { total += (num || 1) * 100; num = 0; }
      else if (ch === '千') { total += (num || 1) * 1000; num = 0; }
      else return null;
    }
    return total + num;
  }
  function cnNumberToken(intPart, fracPart) {
    const n = cnIntToNumber(intPart);
    if (n === null) return null;
    if (fracPart === undefined || fracPart === null) return String(n);
    const map = { 零: '0', 〇: '0', 一: '1', 二: '2', 两: '2', 三: '3', 四: '4', 五: '5', 六: '6', 七: '7', 八: '8', 九: '9' };
    const frac = [...fracPart].map(c => map[c] || '').join('');
    return frac ? `${n}.${frac}` : String(n);
  }
  function normalizeSpokenText(raw) {
    let text = String(raw || '');
    // 中文标点 → 空格：避免识别结果里的逗号把「入库牛奶2瓶，单价6.95元」拆成两条
    text = text.replace(/[，,。；;、！!？?：:]/g, ' ');
    const unitPat = '千克|毫升|克|升|瓶|袋|盒|份|个|杯|箱|包|桶|罐|支|把|斤|组|件|提|条|块|片|元|kg|KG|g|ml|mL|L';
    // 中文数字 + 单位/元，如「两瓶」「四点九元」「二十五克」→ 2瓶 / 4.9元 / 25克
    text = text.replace(new RegExp(`([零〇一二两三四五六七八九十百千]+)(?:点([零〇一二三四五六七八九]+))?(?=(?:${unitPat}))`, 'g'),
      (m, i, f) => cnNumberToken(i, f) ?? m);
    // 「单价四点九」「数量两」等后接无单位数字
    text = text.replace(/((?:单价|价格|进价|售价|数量)\s*)([零〇一二两三四五六七八九十百千]+)(?:点([零〇一二三四五六七八九]+))?/g,
      (m, pre, i, f) => pre + (cnNumberToken(i, f) ?? i));
    // 日期：十二月三十号 → 12-30
    text = text.replace(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/g, '$1-$2');
    return text.replace(/\s+/g, ' ').trim();
  }

  // 语音识别结果追加到输入框：不覆盖已有内容，多次语音之间用一个空格分隔
  function appendVoiceText(text) {
    const input = $('sentenceInput');
    const addition = String(text || '').trim();
    if (!input || !addition) return input ? input.value : '';
    const cur = input.value;
    const next = cur.trim() ? cur.replace(/\s+$/, '') + ' ' + addition : addition;
    input.value = next;
    try { input.setSelectionRange(next.length, next.length); } catch (e) { /* 忽略 */ }
    return next;
  }

  // 每日出入库「收货人」自动取当前登录人，不可修改：普通员工用员工名称，内置管理员用登录手机号
  function currentReceiver() {
    const u = window.__COFFEE_REAL_DATA && window.__COFFEE_REAL_DATA.user;
    if (!u) return '';
    return u.receiverName || ((!u.isAdmin && u.displayName) ? u.displayName : (u.username || ''));
  }

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function showFeedback(kind, html) {
    const box = $('voiceFeedback');
    box.hidden = false;
    box.className = 'quick-feedback ' + kind;
    box.innerHTML = html;
  }

  let loadSeq = 0;
  async function load() {
    const seq = ++loadSeq;
    const [records, materials, products, inventory] = await Promise.all([
      CoffeeDB.listStockMovements(),
      CoffeeDB.listMaterials(),
      CoffeeDB.listProducts(),
      CoffeeDB.listInventory(),
    ]);
    if (seq !== loadSeq) return;
    state.records = records || [];
    state.materials = materials || [];
    state.products = products || [];
    state.inventory = inventory || [];
    render();
  }

  function renderKpis() {
    const today = dateLocal();
    const month = today.slice(0, 7);
    const sum = (list, field) => list.reduce((acc, x) => acc + (Number(x[field]) || 0), 0);
    const todayRows = state.records.filter(x => x.date === today);
    const monthRows = state.records.filter(x => String(x.date).startsWith(month));
    const set = (id, val) => { $(id).textContent = val; };
    const tin = todayRows.filter(x => x.direction === '入库');
    const tout = todayRows.filter(x => x.direction === '出库');
    const min = monthRows.filter(x => x.direction === '入库');
    const mout = monthRows.filter(x => x.direction === '出库');
    set('kpiTodayInCount', tin.reduce((a, x) => a + (Number(x.quantity) || 0), 0));
    set('kpiTodayOutCount', tout.reduce((a, x) => a + (Number(x.quantity) || 0), 0));
    set('kpiMonthInCount', min.reduce((a, x) => a + (Number(x.quantity) || 0), 0));
    set('kpiMonthOutCount', mout.reduce((a, x) => a + (Number(x.quantity) || 0), 0));
    set('kpiTodayInAmount', money(sum(tin, 'amount')));
    set('kpiTodayOutAmount', money(sum(tout, 'amount')));
    set('kpiMonthInAmount', money(sum(min, 'amount')));
    set('kpiMonthOutAmount', money(sum(mout, 'amount')));
    const d = new Date();
    const week = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()];
    $('todayLine').textContent = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${week}`;
  }

  function filteredRecords() {
    const date = $('filterDate').value;
    const dir = $('filterType').value;
    const kw = $('filterKeyword').value.trim().toLowerCase();
    return state.records.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))
      .filter(x => (!date || x.date === date)
        && (!dir || x.direction === dir)
        && (!kw || [x.code, x.name, x.spec, x.receiver, x.note].some(v => String(v || '').toLowerCase().includes(kw))));
  }

  // 电脑端：表格行；手机端：卡片列表（两套布局分开渲染，由 CSS 按屏幕宽度切换）
  function stockCardHtml(x) {
    const isOut = x.direction === '出库';
    const specQty = [x.spec, `${x.quantity}${x.unit || ''}`].filter(Boolean).join(' · ');
    const priceText = Number(x.unitPrice) ? `${money(x.unitPrice)}${x.unit ? ' / ' + esc(x.unit) : ''}` : '';
    const receiver = x.receiver ? esc(x.receiver) : '—';
    const note = x.note ? `<p class="stock-item-note">备注：${esc(x.note)}</p>` : '';
    return `<article class="stock-item ${isOut ? 'is-out' : 'is-in'}" data-id="${esc(x.id)}">
      <div class="stock-item-top">
        <span class="status ${isOut ? '' : 'active'}">${esc(x.direction)}</span>
        <h3 class="stock-item-name">${esc(x.name)}</h3>
        <span class="stock-item-amount">${money(x.amount)}</span>
      </div>
      <div class="stock-item-sub">
        <span>${esc(specQty || '—')}</span>
        <span>${priceText || '未维护单价'}</span>
      </div>
      <div class="stock-item-meta">
        <span>${esc(x.date)}</span>
        <span>收货人：${receiver}</span>
      </div>
      ${note}
      <div class="stock-item-actions">
        <button type="button" class="si-btn" data-edit="${esc(x.id)}">编辑</button>
        <button type="button" class="si-btn danger" data-del="${esc(x.id)}">删除</button>
      </div>
    </article>`;
  }

  function render() {
    renderKpis();
    const rows = filteredRecords();
    const tbody = $('stockRows');
    tbody.innerHTML = rows.map(x => `<tr>
      <td>${esc(x.date)}</td>
      <td><span class="status ${x.direction === '出库' ? '' : 'active'}">${esc(x.direction)}</span></td>
      <td>${esc(x.code)}</td>
      <td><strong>${esc(x.name)}</strong></td>
      <td>${esc(x.spec)}</td>
      <td>${esc(x.unit)}</td>
      <td class="num">${esc(x.quantity)}</td>
      <td class="num">${Number(x.unitPrice) ? money(x.unitPrice) : '<span style="color:#b8c2cf">—</span>'}</td>
      <td class="num amount">${money(x.amount)}</td>
      <td>${esc(x.receiver)}</td>
      <td class="actions"><button class="text-btn" data-edit="${esc(x.id)}">编辑</button><button class="text-btn danger" data-del="${esc(x.id)}">删除</button></td>
    </tr>`).join('');
    const cards = $('stockCards');
    if (cards) cards.innerHTML = rows.map(stockCardHtml).join('');
    $('stockEmpty').hidden = rows.length > 0;
    $('recordCount').textContent = `共 ${rows.length} 条`;
  }

  /* ---------- 产品编码 / 名称 / 规格型号 / 单位：以「库存与成本」为准，自动带出且不可修改 ---------- */
  const INV_ZONES = ['吧台库存', '厨房库存', '仓库库存'];
  function invOptionLabel(x) {
    return [x.name, x.spec || '', x.unit || ''].filter(Boolean).join(' · ');
  }
  function inventorySorted() {
    return state.inventory.slice().sort((a, b) => {
      const za = INV_ZONES.indexOf(a.zone), zb = INV_ZONES.indexOf(b.zone);
      return (za < 0 ? 99 : za) - (zb < 0 ? 99 : zb) || (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
    });
  }
  function inventorySelectItems() {
    return inventorySorted().map(x => ({
      id: x.id,
      label: invOptionLabel(x),
      meta: String(x.zone || '').replace('库存', ''),
      search: `${x.zone || ''} ${x.brand || ''} ${x.supplier || ''}`,
    }));
  }
  // 可搜索下拉选择框：输入关键字过滤，支持键盘上下选择
  function createSearchSelect(opts) {
    const mount = typeof opts.mount === 'string' ? $(opts.mount) : opts.mount;
    const items = (opts.items || []).map(it => ({ ...it, id: String(it.id) }));
    const byId = new Map(items.map(it => [it.id, it]));
    const wrap = document.createElement('div');
    wrap.className = 'ss';
    wrap.innerHTML = '<div class="ss-control"><input class="ss-input" type="text" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false"><span class="ss-arrow">▾</span></div>';
    mount.innerHTML = '';
    mount.appendChild(wrap);
    const input = wrap.querySelector('.ss-input');
    const menu = document.createElement('div');
    menu.className = 'ss-menu';
    menu.hidden = true;
    menu.dataset.ssOwner = opts.owner || 'x';
    menu.innerHTML = '<div class="ss-list" role="listbox"></div><div class="ss-empty" hidden>没有匹配的商品</div>';
    document.body.appendChild(menu);
    const list = menu.querySelector('.ss-list');
    const emptyEl = menu.querySelector('.ss-empty');
    const normText = v => String(v || '').toLowerCase().replace(/\s+/g, '');
    let current = opts.value ? String(opts.value) : '';
    let visible = [];
    let active = -1;
    let opened = false;
    const selectedItem = () => byId.get(current) || null;
    const setDisplay = () => {
      const it = selectedItem();
      input.value = it ? it.label : '';
      input.placeholder = opts.placeholder || '搜索并选择商品';
    };
    function positionMenu() {
      const r = input.getBoundingClientRect();
      const width = Math.max(r.width, opts.minWidth || 280);
      menu.style.width = width + 'px';
      menu.style.left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) + 'px';
      const spaceBelow = window.innerHeight - r.bottom - 8;
      if (spaceBelow < 200 && r.top > spaceBelow) {
        menu.style.top = 'auto';
        menu.style.bottom = (window.innerHeight - r.top + 4) + 'px';
        menu.style.maxHeight = Math.min(300, Math.max(120, r.top - 8)) + 'px';
      } else {
        menu.style.bottom = 'auto';
        menu.style.top = (r.bottom + 4) + 'px';
        menu.style.maxHeight = Math.min(300, Math.max(120, spaceBelow)) + 'px';
      }
    }
    function renderList(query) {
      const q = normText(query);
      const filtered = q
        ? items.filter(it => normText(it.label).includes(q) || normText(it.search || '').includes(q))
        : items.slice();
      visible = filtered.length > 150 ? filtered.slice(0, 150) : filtered;
      active = -1;
      emptyEl.hidden = visible.length > 0;
      list.innerHTML = visible.map((it, i) =>
        `<div class="ss-opt${it.id === current ? ' selected' : ''}" data-id="${esc(it.id)}" data-i="${i}" role="option"><span class="ss-opt-main">${esc(it.label)}</span>${it.meta ? `<span class="ss-meta">${esc(it.meta)}</span>` : ''}</div>`).join('');
    }
    function openMenu() {
      if (opened) return;
      opened = true;
      menu.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      positionMenu();
      renderList(input.value === (selectedItem()?.label || '') ? '' : input.value);
      window.addEventListener('resize', positionMenu);
      window.addEventListener('scroll', positionMenu, true);
    }
    function closeMenu(restore = true) {
      if (!opened) return;
      opened = false;
      menu.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      window.removeEventListener('resize', positionMenu);
      window.removeEventListener('scroll', positionMenu, true);
      if (restore) setDisplay();
    }
    function choose(id) {
      current = id ? String(id) : '';
      closeMenu(false);
      setDisplay();
      if (opts.onChange) opts.onChange(current, byId.get(current) || null);
    }
    // 程序化静默聚焦（如弹窗刚打开时）只聚焦输入框，不自动展开下拉列表
    let silentFocus = false;
    input.addEventListener('focus', () => {
      if (silentFocus) { silentFocus = false; return; }
      openMenu();
      try { input.select(); } catch (e) {}
    });
    input.addEventListener('click', () => openMenu());
    input.addEventListener('input', () => {
      if (!opened) {
        opened = true;
        menu.hidden = false;
        input.setAttribute('aria-expanded', 'true');
        positionMenu();
        window.addEventListener('resize', positionMenu);
        window.addEventListener('scroll', positionMenu, true);
      }
      renderList(input.value);
    });
    input.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); closeMenu(); input.blur(); return; }
      if (!opened && (e.key === 'ArrowDown' || e.key === 'Enter')) openMenu();
      if (!opened) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!visible.length) return;
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length;
        list.querySelectorAll('.ss-opt').forEach((el, i) => el.classList.toggle('active', i === active));
        const el = list.querySelector('.ss-opt.active');
        if (el) el.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        if (visible.length) {
          e.preventDefault();
          choose(visible[active >= 0 ? active : 0].id);
        }
      }
    });
    list.addEventListener('mousedown', e => {
      const opt = e.target.closest('.ss-opt');
      if (!opt) return;
      e.preventDefault();
      choose(opt.dataset.id);
    });
    const onDocDown = e => {
      if (!wrap.isConnected) { document.removeEventListener('mousedown', onDocDown, true); return; }
      if (wrap.contains(e.target) || menu.contains(e.target)) return;
      closeMenu();
    };
    document.addEventListener('mousedown', onDocDown, true);
    setDisplay();
    return {
      wrap, menu, input,
      value: () => current,
      setValue(id) { current = id ? String(id) : ''; setDisplay(); },
      setLow(flag) { wrap.classList.toggle('low', Boolean(flag)); },
      focus(silent) {
        if (!silent) {
          // 已聚焦时再调用不会触发 focus 事件，这里直接展开，保证校验失败时的引导有效
          if (document.activeElement === input) openMenu();
          else input.focus();
          return;
        }
        silentFocus = true;
        input.focus();
        silentFocus = false;
      },
      destroy() { closeMenu(false); menu.remove(); document.removeEventListener('mousedown', onDocDown, true); },
    };
  }
  function ensureFormInventorySelect() {
    if (state.formSelect && state.formSelect.wrap.isConnected) return state.formSelect;
    state.formSelect = createSearchSelect({
      mount: $('fNameBox'),
      owner: 'form',
      items: inventorySelectItems(),
      value: state.formInventoryId,
      placeholder: '搜索或点击选择库存商品（名称 / 规格 / 单位）',
      onChange: id => {
        state.formInventoryId = id || '';
        const item = selectedInventory();
        applyInventoryForm(item);
        $('fUnitPrice').value = item ? (inventoryDefaultPrice(item) || '') : '';
        autoAmount();
      },
    });
    return state.formSelect;
  }
  function applyInventoryForm(item) {
    $('fCode').value = item ? (item.barcode || '') : '';
    $('fSpec').value = item ? (item.spec || '') : '';
    $('fUnit').value = item ? (item.unit || '') : '';
  }
  function findInventoryForRecord(record) {
    if (!record) return null;
    const list = state.inventory;
    if (record.inventoryId) {
      const hit = list.find(x => x.id === record.inventoryId);
      if (hit) return hit;
    }
    const name = String(record.name || '').trim();
    if (!name) return null;
    const sameName = list.filter(x => x.name === name);
    if (!sameName.length) return null;
    const spec = String(record.spec || '').trim();
    return (spec && sameName.find(x => (x.spec || '') === spec)) || sameName[0];
  }
  function selectedInventory() {
    return state.inventory.find(x => x.id === state.formInventoryId) || null;
  }

  // 手机端（≤768px）使用更短的输入框占位提示，电脑端保持完整说明
  function syncPhonePlaceholders() {
    const phone = window.matchMedia('(max-width: 768px)').matches;
    ['fUnitPrice', 'fAmount'].forEach(id => {
      const el = $(id);
      if (!el || !el.dataset.phMobile) return;
      if (el.dataset.phDesktop === undefined) el.dataset.phDesktop = el.getAttribute('placeholder') || '';
      el.placeholder = phone ? el.dataset.phMobile : el.dataset.phDesktop;
    });
  }

  function openModal(record) {
    state.editingId = record ? record.id : null;
    $('modalTitle').textContent = record ? '编辑出入库记录' : '新增出入库记录';
    $('fDate').value = record ? record.date : dateLocal();
    $('fDirection').value = record ? record.direction : '入库';
    const inv = findInventoryForRecord(record);
    state.formInventoryId = inv ? inv.id : '';
    ensureFormInventorySelect().setValue(state.formInventoryId);
    if (inv) applyInventoryForm(inv);
    else if (record) {
      // 历史记录未关联库存：先只读展示原值，保存时须重新从库存中选择
      $('fCode').value = record.code || '';
      $('fSpec').value = record.spec || '';
      $('fUnit').value = record.unit || '';
    } else applyInventoryForm(null);
    $('fQuantity').value = record ? record.quantity ?? '' : '';
    // 单价取自「库存与成本」的进货价，只读不可改；历史未匹配库存的记录先展示原价，重新选择商品后自动刷新
    $('fUnitPrice').value = inv ? (inventoryDefaultPrice(inv) || '') : (record && record.unitPrice ? record.unitPrice : '');
    $('fAmount').value = '';
    autoAmount();
    if (!$('fAmount').value && record && record.amount) $('fAmount').value = record.amount;
    $('fReceiver').value = record ? (record.receiver || currentReceiver()) : currentReceiver();
    $('fNote').value = record ? record.note || '' : '';
    $('stockModal').classList.add('show');
    // 弹窗打开时静默聚焦产品名称输入框：可直接键入搜索，但不自动弹出下拉列表
    setTimeout(() => { if (state.formSelect) state.formSelect.focus(true); }, 30);
  }

  function closeModal() { $('stockModal').classList.remove('show'); state.editingId = null; }

  function autoAmount() {
    const q = Number($('fQuantity').value);
    const p = Number($('fUnitPrice').value);
    if (Number.isFinite(q) && Number.isFinite(p) && q > 0 && p > 0) {
      $('fAmount').value = (Math.round(q * p * 100) / 100).toFixed(2);
    } else {
      $('fAmount').value = '';
    }
  }

  /* ---------- 相似度匹配（库存与成本）与二次确认 ---------- */
  function normName(v) {
    return String(v || '').replace(/[\s·・,，。;；:：()（）\[\]【】'"“”‘’\/]/g, '').toLowerCase();
  }
  function charBigrams(v) {
    const out = [];
    for (let i = 0; i < v.length - 1; i++) out.push(v.slice(i, i + 2));
    return out;
  }
  function nameSimilarity(a, b) {
    const x = normName(a), y = normName(b);
    if (!x || !y) return 0;
    if (x === y) return 1;
    if (x.includes(y) || y.includes(x)) {
      const shorter = Math.min(x.length, y.length), longer = Math.max(x.length, y.length);
      return Math.min(0.95, 0.55 + 0.42 * (shorter / longer));
    }
    const A = charBigrams(x), B = charBigrams(y);
    let dice = 0;
    if (A.length && B.length) {
      const map = new Map();
      A.forEach(g => map.set(g, (map.get(g) || 0) + 1));
      let inter = 0;
      B.forEach(g => { const c = map.get(g) || 0; if (c > 0) { inter++; map.set(g, c - 1); } });
      dice = (2 * inter) / (A.length + B.length);
    }
    const sa = new Set(x.split('')), sb = new Set(y.split(''));
    let common = 0;
    sb.forEach(ch => { if (sa.has(ch)) common++; });
    const jac = common / Math.max(sa.size, sb.size);
    return Math.max(dice, jac * 0.75);
  }
  // 相似度 >= 0.8 自动匹配；低于阈值不预选，必须由人工确认（二次确认）
  const MATCH_AUTO_THRESHOLD = 0.8;
  function matchInventory(rawName, rawSpec) {
    const scored = [];
    for (const item of state.inventory) {
      const base = nameSimilarity(rawName, item.name);
      if (base <= 0) continue;
      let score = base;
      if (rawSpec && item.spec && normName(rawSpec) === normName(item.spec)) score = Math.min(1, score + 0.03);
      scored.push({ item, score });
    }
    scored.sort((a, b) => b.score - a.score || (Number(a.item.sortOrder) || 0) - (Number(b.item.sortOrder) || 0));
    return scored;
  }
  function inventoryDefaultPrice(item) {
    if (!item) return 0;
    const v = item.purchasePrice ?? item.salePrice ?? 0;
    return Number(v) > 0 ? Number(v) : 0;
  }
  function pendingOptionsHtml(matches, selectedId) {
    const top = matches.slice(0, 8);
    const topIds = new Set(top.map(m => m.item.id));
    let html = `<option value="">${top.length ? '请选择匹配的库存商品（不选则不保存）' : '库存中无相近商品，请手动选择'}</option>`;
    if (top.length) {
      html += '<optgroup label="相似候选（按相似度排序）">' + top.map(m =>
        `<option value="${esc(m.item.id)}"${m.item.id === selectedId ? ' selected' : ''}>${esc(invOptionLabel(m.item))}（相似度 ${Math.round(m.score * 100)}%）</option>`).join('') + '</optgroup>';
    }
    const sorted = state.inventory.slice().sort((a, b) => {
      const za = INV_ZONES.indexOf(a.zone), zb = INV_ZONES.indexOf(b.zone);
      return (za < 0 ? 99 : za) - (zb < 0 ? 99 : zb) || (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
    });
    for (const zone of INV_ZONES) {
      const items = sorted.filter(x => x.zone === zone && !topIds.has(x.id));
      if (!items.length) continue;
      html += `<optgroup label="全部 · ${esc(zone)}">` + items.map(x =>
        `<option value="${esc(x.id)}"${x.id === selectedId ? ' selected' : ''}>${esc(invOptionLabel(x))}</option>`).join('') + '</optgroup>';
    }
    const rest = sorted.filter(x => !INV_ZONES.includes(x.zone) && !topIds.has(x.id));
    if (rest.length) {
      html += '<optgroup label="全部 · 其他">' + rest.map(x =>
        `<option value="${esc(x.id)}"${x.id === selectedId ? ' selected' : ''}>${esc(invOptionLabel(x))}</option>`).join('') + '</optgroup>';
    }
    return html;
  }
  function updatePendingSummary() {
    const need = state.pending.filter(p => !p.inventoryId).length;
    const summary = $('pendingSummary');
    if (summary) summary.textContent = need ? `${need} 条商品匹配待确认，确认后才会保存` : '全部已匹配库存商品，确认后保存';
    const btn = $('pendingSaveBtn');
    if (btn) btn.textContent = `确认保存（${state.pending.length} 条）`;
    const cnt = $('pendingCount');
    if (cnt) cnt.textContent = `共 ${state.pending.length} 条`;
  }
  function clearPending() {
    state.pending.forEach(p => { if (p._ss) p._ss.destroy(); });
    state.pending = [];
    state.pendingFailed = [];
    document.querySelectorAll('body > .ss-menu[data-ss-owner="pending"]').forEach(m => m.remove());
    const panel = $('pendingPanel');
    if (panel) panel.hidden = true;
    const rows = $('pendingRows');
    if (rows) rows.innerHTML = '';
  }
  function renderPending() {
    const panel = $('pendingPanel');
    if (!panel) return;
    if (!state.pending.length) { clearPending(); return; }
    panel.hidden = false;
    document.querySelectorAll('body > .ss-menu[data-ss-owner="pending"]').forEach(m => m.remove());
    $('pendingRows').innerHTML = state.pending.map((p, idx) => {
      const matches = matchInventory(p.rawName, p.spec || '');
      const top = matches[0] || null;
      const needConfirm = !p.inventoryId;
      const scoreShown = p.inventoryId
        ? (matches.find(m => m.item.id === p.inventoryId)?.score ?? p.bestScore ?? 0)
        : (top ? top.score : 0);
      const badge = p.inventoryId
        ? (scoreShown >= 0.999
          ? '<span class="match-badge ok">✓ 已匹配（完全一致）</span>'
          : scoreShown >= MATCH_AUTO_THRESHOLD
            ? `<span class="match-badge ok">✓ 已自动匹配（相似度 ${Math.round(scoreShown * 100)}%）</span>`
            : '<span class="match-badge ok">✓ 已手动确认</span>')
        : `<span class="match-badge warn">${top ? `相似度 ${Math.round(top.score * 100)}%，请确认` : '未匹配，请手动选择'}</span>`;
      return `<tr data-idx="${idx}" class="${needConfirm ? 'need-confirm' : ''}">
        <td data-label="日期"><input type="date" data-f="date" value="${esc(p.date)}"></td>
        <td data-label="方向"><select data-f="direction"><option value="入库"${p.direction === '入库' ? ' selected' : ''}>入库</option><option value="出库"${p.direction === '出库' ? ' selected' : ''}>出库</option></select></td>
        <td class="inv-cell" data-label="库存商品">
          <div class="ss-host" data-ss-idx="${idx}"></div>
          <div class="match-line"><span class="raw-name">识别文本：${esc(p.rawName || '—')}</span>${badge}</div>
        </td>
        <td data-label="数量"><input type="number" data-f="quantity" inputmode="decimal" min="0" step="0.001" value="${p.quantity}"></td>
        <td class="num unit-price" data-label="单价">${p.unitPrice ? money(p.unitPrice) : '<span style="color:#b8c2cf">—</span>'}</td>
        <td class="num amount" data-label="金额">${money(p.amount)}</td>
        <td class="receiver-cell" data-label="收货人">${esc(p.receiver || currentReceiver())}</td>
        <td class="pending-op" data-label=""><button type="button" class="text-btn danger" data-drop="${idx}">忽略</button></td>
      </tr>`;
    }).join('');
    // 为每行挂载可搜索的库存商品选择框（相似候选排前，其余为全部库存）
    $('pendingRows').querySelectorAll('.ss-host[data-ss-idx]').forEach(host => {
      const idx = Number(host.dataset.ssIdx);
      const p = state.pending[idx];
      if (!p) return;
      const matches = matchInventory(p.rawName, p.spec || '');
      p._ss = createSearchSelect({
        mount: host,
        owner: 'pending',
        items: pendingSelectItems(matches),
        value: p.inventoryId || '',
        placeholder: matches.length ? '搜索或点击选择库存商品' : '库存中无相近商品，请搜索选择',
        minWidth: 300,
        onChange: id => applyPendingSelection(idx, id),
      });
      p._ss.setLow(!p.inventoryId);
    });
    updatePendingSummary();
  }

  // 待确认行候选项：相似度前 8 单独标注，其余为全部库存
  function pendingSelectItems(matches) {
    const top = matches.slice(0, 8);
    const topIds = new Set(top.map(m => m.item.id));
    const items = top.map(m => ({ id: m.item.id, label: invOptionLabel(m.item), meta: `相似度 ${Math.round(m.score * 100)}%`, search: '' }));
    for (const x of inventorySorted()) {
      if (topIds.has(x.id)) continue;
      items.push({ id: x.id, label: invOptionLabel(x), meta: String(x.zone || '').replace('库存', ''), search: `${x.zone || ''} ${x.brand || ''} ${x.supplier || ''}` });
    }
    return items;
  }

  // 待确认行：选择/更改库存商品后刷新匹配徽标、单价（若原为空）与金额
  function applyPendingSelection(idx, id) {
    const p = state.pending[idx];
    if (!p) return;
    p.inventoryId = id || '';
    const item = state.inventory.find(x => x.id === p.inventoryId) || null;
    p.unitPrice = item ? inventoryDefaultPrice(item) : 0;
    p.amount = Math.round(p.quantity * p.unitPrice * 100) / 100;
    const tr = document.querySelector(`#pendingRows tr[data-idx="${idx}"]`);
    if (!tr) return;
    const matches = matchInventory(p.rawName, p.spec);
    const score = item ? (matches.find(m => m.item.id === item.id)?.score ?? p.bestScore) : 0;
    tr.classList.toggle('need-confirm', !item);
    if (p._ss) p._ss.setLow(!item);
    const badge = tr.querySelector('.match-badge');
    if (badge) {
      badge.className = 'match-badge ' + (item ? 'ok' : 'warn');
      badge.textContent = item
        ? (score >= 0.999 ? '✓ 已匹配（完全一致）'
          : score >= MATCH_AUTO_THRESHOLD ? `✓ 已自动匹配（相似度 ${Math.round(score * 100)}%）`
          : '✓ 已手动确认')
        : `请确认最接近的商品${p.bestItem ? '：' + p.bestItem.name : ''}`;
    }
    const priceCell = tr.querySelector('td.unit-price');
    if (priceCell) priceCell.innerHTML = p.unitPrice ? money(p.unitPrice) : '<span style="color:#b8c2cf">—</span>';
    const cell = tr.querySelector('td.amount');
    if (cell) cell.textContent = money(p.amount);
    if (item) p.bestScore = Math.max(p.bestScore || 0, score);
    updatePendingSummary();
  }

  async function handleParse() {
    const text = $('sentenceInput').value.trim();
    if (!text) { toast('请先用语音或文字输入一句话'); return; }
    // 解析词表以「库存与成本」商品优先，其次兼容历史记录
    const invCatalog = state.inventory.map(x => ({ name: x.name, spec: x.spec || '', unit: x.unit || '', code: '', unitPrice: 0 }));
    const parsed = window.parseStockSentence(text, [invCatalog, state.records, state.materials, state.products]);
    if (!parsed.records.length) {
      showFeedback('warn', '未能自动识别完整记录，已为你打开填写表单，请从库存列表中选择产品并补充数量后保存。');
      openModal({ date: dateLocal(), direction: /出库|领用|发出/.test(text) ? '出库' : '入库', note: '待补充' });
      return;
    }
    state.pendingFailed = parsed.failed || [];
    state.pending = parsed.records.map((r, i) => {
      const matches = matchInventory(r.name, r.spec);
      const top = matches[0] || null;
      const autoItem = top && top.score >= MATCH_AUTO_THRESHOLD ? top.item : null;
      // 单价固定取库存与成本的进货价（未匹配到商品时为 0），不支持手改
      const unitPrice = autoItem ? inventoryDefaultPrice(autoItem) : 0;
      const quantity = Number(r.quantity) || 0;
      return {
        key: 'p' + i + '_' + Date.now(),
        date: r.date, direction: r.direction,
        rawName: r.name || '', spec: r.spec || '', note: r.note || '一句话录入',
        inventoryId: autoItem ? autoItem.id : '',
        bestScore: top ? top.score : 0,
        bestItem: top ? top.item : null,
        quantity, unitPrice,
        amount: Math.round(quantity * unitPrice * 100) / 100,
        // 收货人固定为当前登录人，忽略语句中识别到的「收货人XXX」
        receiver: currentReceiver() || r.receiver || '',
      };
    });
    state.lastAddedIds = [];
    renderPending();
    $('voiceFeedback').hidden = true;
    toast(`已识别 ${state.pending.length} 条，请核对后点「确认保存」`);
    $('pendingPanel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function bindPendingEvents() {
    const rows = $('pendingRows');
    if (!rows) return;
    rows.addEventListener('input', e => {
      const tr = e.target.closest('tr[data-idx]');
      if (!tr) return;
      const p = state.pending[Number(tr.dataset.idx)];
      if (!p) return;
      const f = e.target.dataset.f;
      if (f === 'date') p.date = e.target.value;
      else if (f === 'quantity') {
        p.quantity = Number(e.target.value) || 0;
        p.amount = Math.round(p.quantity * p.unitPrice * 100) / 100;
        const cell = tr.querySelector('td.amount');
        if (cell) cell.textContent = money(p.amount);
      }
    });
    rows.addEventListener('change', e => {
      const tr = e.target.closest('tr[data-idx]');
      if (!tr) return;
      const p = state.pending[Number(tr.dataset.idx)];
      if (!p) return;
      const f = e.target.dataset.f;
      if (f === 'direction') { p.direction = e.target.value; }
    });
    rows.addEventListener('click', e => {
      const drop = e.target.closest('[data-drop]');
      if (!drop) return;
      state.pending.splice(Number(drop.dataset.drop), 1);
      if (state.pending.length) renderPending(); else clearPending();
    });
    $('pendingCancelBtn').addEventListener('click', () => { clearPending(); toast('已取消本次录入'); });
    $('pendingSaveBtn').addEventListener('click', confirmPendingSave);
  }

  async function confirmPendingSave() {
    if (!state.pending.length) return;
    const out = [];
    for (let i = 0; i < state.pending.length; i++) {
      const p = state.pending[i];
      const item = state.inventory.find(x => x.id === p.inventoryId);
      if (!item) {
        toast(`第 ${i + 1} 条还没有选择匹配的库存商品，请先确认`);
        if (p._ss) p._ss.focus();
        return;
      }
      if (!p.date) { toast(`第 ${i + 1} 条日期无效`); return; }
      if (!Number.isFinite(p.quantity) || p.quantity <= 0) { toast(`第 ${i + 1} 条数量无效`); return; }
      out.push({
        id: 'stock_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
        inventoryId: item.id,
        date: p.date, direction: p.direction === '出库' ? '出库' : '入库',
        code: item.barcode || '', name: item.name, spec: item.spec || '', unit: item.unit || '',
        quantity: p.quantity,
        unitPrice: inventoryDefaultPrice(item),
        amount: Math.round(p.quantity * inventoryDefaultPrice(item) * 100) / 100,
        receiver: p.receiver || currentReceiver(),
        note: p.note || '一句话录入',
      });
    }
    const failedCount = (state.pendingFailed || []).length;
    const btn = $('pendingSaveBtn');
    btn.disabled = true;
    try {
      await CoffeeDB.upsertStockMovements(out);
      await load();
      state.lastAddedIds = out.map(x => x.id);
      clearPending();
      const desc = out.map(r => `${r.date} ${r.direction} ${r.name}${r.quantity}${r.unit}${money(r.amount)}`).join('；');
      showFeedback('ok', `已保存 ${out.length} 笔：${esc(desc)}${failedCount ? `（${failedCount} 句未识别）` : ''}<button class="undo" id="undoBtn" type="button">撤销本次录入</button>`);
      $('undoBtn').onclick = async () => {
        for (const id of state.lastAddedIds) await CoffeeDB.removeStockMovement(id);
        state.lastAddedIds = [];
        $('voiceFeedback').hidden = true;
        await load();
        toast('已撤销本次录入');
      };
      $('sentenceInput').value = '';
      toast(`已保存 ${out.length} 笔出入库记录`);
    } catch (err) {
      showFeedback('warn', '保存失败：' + esc(err.message || '请重试'));
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------- 语音识别辅助：采样率转换 / PCM 编码 ---------- */
  function downsampleTo16k(input, inRate) {
    if (!inRate || inRate <= 16000) return input;
    const ratio = inRate / 16000;
    const outLen = Math.floor(input.length / ratio);
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(Math.floor((i + 1) * ratio), input.length);
      let sum = 0;
      for (let j = start; j < end; j++) sum += input[j];
      out[i] = sum / Math.max(1, end - start);
    }
    return out;
  }
  function floatToPcm16(f32) {
    const out = new Int16Array(f32.length);
    for (let i = 0; i < f32.length; i++) {
      const x = Math.max(-1, Math.min(1, f32[i]));
      out[i] = x < 0 ? Math.round(x * 0x8000) : Math.round(x * 0x7fff);
    }
    return out;
  }
  function pcmToBase64(pcm) {
    const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }
  // 语音识别服务是否已开通（服务端配置百度短语音后为 true）
  const speechCfgPromise = fetch('/api/speech/config', { credentials: 'same-origin' })
    .then(r => (r.ok ? r.json() : null)).catch(() => null);

  function initVoice() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const btn = $('voiceBtn');
    const tip = $('voiceTip');
    const ua = navigator.userAgent || '';
    const inWeChat = /MicroMessenger/i.test(ua);
    const isMobile = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua);

    const say = (kind, html) => {
      if (!tip) { toast(html.replace(/<[^>]+>/g, '')); return; }
      tip.hidden = false;
      tip.className = 'voice-tip' + (kind === 'info' ? ' info' : '');
      tip.innerHTML = html;
    };
    const hideTip = () => { if (tip) tip.hidden = true; };
    const focusInput = () => $('sentenceInput').focus();
    const keyHint = '直接点下方输入框，用手机键盘上的 🎤 语音键把话「说」成文字（微信和所有手机都支持），再点「识别并录入」。';
    const resetBtn = () => { btn.classList.remove('recording'); btn.disabled = false; btn.textContent = '🎙 语音输入'; };

    // 手机端常驻轻提示：键盘语音始终可用
    if (isMobile) say('info', `<b>手机端语音录入：</b>${keyHint}`);

    let speechCfg = null;
    let serverRec = null;   // 服务端语音录音中：{ finish(), cancel() }
    let recognizing = false;

    /* ----- 方式一：录音上传 → 服务端语音识别（微信内也可用，需服务端已开通） ----- */
    async function startServerRecording() {
      const maxSec = Math.max(5, Math.min(60, Number(speechCfg.maxSeconds) || 30));
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        say('warn', `<b>当前环境无法调用麦克风录音。</b><br>${keyHint}`);
        return;
      }
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch (err) {
        const name = err && err.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
          say('warn', `<b>麦克风权限被拒绝。</b><br>请在微信/浏览器弹出的提示里允许使用麦克风后重试；也可以${keyHint}`);
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          say('warn', `<b>没有检测到麦克风。</b><br>请检查设备麦克风，或${keyHint}`);
        } else {
          say('warn', `<b>当前环境无法调用麦克风录音（${esc(name || '未知原因')}）。</b><br>${keyHint}`);
        }
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      let ctx, source, proc, mute;
      try {
        ctx = new AC();
        if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
        source = ctx.createMediaStreamSource(stream);
        proc = ctx.createScriptProcessor(4096, 1, 1);
        mute = ctx.createGain();
        mute.gain.value = 0;
      } catch (err) {
        stream.getTracks().forEach(t => t.stop());
        if (ctx) { try { ctx.close(); } catch {} }
        say('warn', `<b>当前环境无法录音。</b><br>${keyHint}`);
        return;
      }
      const inRate = ctx.sampleRate;
      const chunks = [];
      let total = 0;
      let ended = false;
      const limitSamples = maxSec * inRate;
      proc.onaudioprocess = ev => {
        if (ended) return;
        const data = ev.inputBuffer.getChannelData(0);
        chunks.push(new Float32Array(data));
        total += data.length;
        if (total >= limitSamples) finish();
      };
      source.connect(proc);
      proc.connect(mute);
      mute.connect(ctx.destination);
      btn.classList.add('recording');
      btn.textContent = '⏹ 说完了';
      toast(`正在录音（最长 ${maxSec} 秒），说完点「说完了」`);
      serverRec = { finish, cancel: () => { cleanup(); resetBtn(); } };

      function cleanup() {
        ended = true;
        try { proc.disconnect(); } catch {}
        try { source.disconnect(); } catch {}
        try { mute.disconnect(); } catch {}
        stream.getTracks().forEach(t => t.stop());
        try { ctx.close(); } catch {}
        serverRec = null;
      }

      async function finish() {
        if (ended) return;
        cleanup();
        if (total < inRate * 0.25) { resetBtn(); toast('录音太短，请说完整一句后再点「说完了」'); return; }
        const all = new Float32Array(total);
        let off = 0;
        for (const c of chunks) { all.set(c, off); off += c.length; }
        btn.disabled = true;
        btn.textContent = '⏳ 识别中…';
        try {
          const pcm = floatToPcm16(downsampleTo16k(all, inRate));
          const res = await fetch('/api/speech', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audio: pcmToBase64(pcm), sampleRate: 16000 }),
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(json?.error?.message || '语音识别失败，请重试');
          const text = normalizeSpokenText(json.text || '');
          if (!text) throw new Error('没有识别到语音，请再说一次');
          hideTip();
          appendVoiceText(text);
          resetBtn();
          await handleParse();
        } catch (err) {
          resetBtn();
          toast(err.message || '语音识别失败，请重试');
        }
      }
    }

    /* ----- 方式二：浏览器自带语音识别（Safari / Chrome 等，微信内不可用） ----- */
    let recognition = null;
    const stopWebSpeechUi = () => { recognition = null; resetBtn(); };
    function startWebSpeech() {
      if (recognition) { try { recognition.stop(); } catch { stopWebSpeechUi(); } return; }
      if (recognizing) return;
      recognition = new SR();
      recognition.lang = 'zh-CN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      btn.classList.add('recording');
      btn.textContent = '⏹ 停止';
      toast('正在聆听，请说出出入库内容…');
      recognition.onresult = event => {
        const transcript = normalizeSpokenText(event.results?.[0]?.[0]?.transcript || '');
        if (transcript) {
          hideTip();
          appendVoiceText(transcript);
          handleParse();
        }
      };
      recognition.onerror = event => {
        const code = event.error || '';
        if (code === 'aborted') return;
        if (code === 'no-speech') { toast('没有听到声音，请靠近麦克风再试一次'); return; }
        if (code === 'not-allowed') {
          say('warn', `<b>麦克风权限被拒绝。</b><br>请在浏览器地址栏允许麦克风权限后重试；也可以${keyHint}`);
          return;
        }
        if (code === 'audio-capture') {
          say('warn', `<b>没有检测到麦克风。</b><br>请检查设备麦克风，或${keyHint}`);
          return;
        }
        if (code === 'network') {
          say('warn', `<b>浏览器语音服务连接失败（国内网络常无法访问该服务）。</b><br>${keyHint}`);
          return;
        }
        say('warn', `<b>当前环境无法使用网页语音识别（${esc(code || '未知原因')}）。</b><br>${keyHint}`);
      };
      recognition.onend = stopWebSpeechUi;
      try { recognition.start(); } catch {
        stopWebSpeechUi();
        say('warn', `<b>语音识别启动失败。</b><br>${keyHint}`);
      }
    }

    btn.onclick = async () => {
      if (serverRec) { serverRec.finish(); return; }
      if (recognizing) return;
      if (!speechCfg) {
        recognizing = true;
        try { speechCfg = await speechCfgPromise; } finally { recognizing = false; }
      }
      if (speechCfg && speechCfg.enabled) {
        await startServerRecording();
        return;
      }
      // 服务端语音未开通：降级为微信提示 / 浏览器语音识别
      if (inWeChat) {
        say('warn', `<b>当前在微信内置浏览器，微信不支持网页直接调用语音识别。</b><br>请任选一种：<br>① ${keyHint}<br>② 点右上角「···」→「在浏览器打开」，在 Safari / 系统浏览器里再点 🎙 语音输入。`);
        focusInput();
        return;
      }
      if (!SR) {
        say('warn', `<b>当前浏览器不支持网页语音识别。</b><br>${keyHint}`);
        focusInput();
        return;
      }
      startWebSpeech();
    };

    speechCfgPromise.then(cfg => {
      if (cfg && cfg.enabled) {
        btn.title = `点击开始说话，自动转成文字（${cfg.engine === 'local' ? '服务器本地离线识别' : '云端识别'}，最长 ${cfg.maxSeconds || 30} 秒）`;
        if (isMobile) hideTip();
      } else if (inWeChat) {
        btn.title = '微信内置浏览器不支持网页语音识别，请用键盘语音或到系统浏览器打开';
      }
    });
  }


  function exportCsv() {
    const rows = filteredRecords();
    const header = ['日期', '入库/出库', '产品编码', '产品名称', '规格型号', '单位', '数量', '单价', '金额', '收货人', '备注'];
    const lines = [header.join(',')].concat(rows.map(x => [
      x.date, x.direction, x.code, x.name, x.spec, x.unit, x.quantity,
      x.unitPrice, x.amount, x.receiver, x.note,
    ].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')));
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `每日出入库_${dateLocal()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // 手机端筛选工具栏：默认收起，点「筛选」才展开搜索/日期/类型/重置/导出；有筛选条件时收起态高亮提示
  function syncFilterToggle() {
    const tb = $('stockToolbar'), btn = $('filterToggleBtn'), label = $('filterToggleLabel');
    if (!tb || !btn || !label) return;
    const expanded = tb.classList.contains('expanded');
    const active = Boolean($('filterKeyword').value.trim() || $('filterDate').value || $('filterType').value);
    btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    btn.classList.toggle('active', !expanded && active);
    label.textContent = expanded ? '收起' : (active ? '已筛选' : '筛选');
  }

  function bind() {
    const filterToggle = $('filterToggleBtn');
    if (filterToggle) filterToggle.addEventListener('click', () => {
      $('stockToolbar').classList.toggle('expanded');
      syncFilterToggle();
    });
    $('addRecordBtn').addEventListener('click', e => { e.preventDefault(); openModal(null); });
    $('closeModalBtn').addEventListener('click', closeModal);
    $('cancelModalBtn').addEventListener('click', closeModal);
    $('stockModal').addEventListener('click', e => { if (e.target === $('stockModal')) closeModal(); });
    bindPendingEvents();
    $('fQuantity').addEventListener('input', autoAmount);
    $('stockForm').addEventListener('submit', async e => {
      e.preventDefault();
      const item = selectedInventory();
      if (!item) { toast('请从列表选择「库存与成本」中的产品'); if (state.formSelect) state.formSelect.focus(); return; }
      const rec = {
        id: state.editingId || 'stock_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
        inventoryId: item.id,
        date: $('fDate').value,
        direction: $('fDirection').value,
        code: item.barcode || '',
        name: item.name,
        spec: item.spec || '',
        unit: item.unit || '',
        quantity: Number($('fQuantity').value),
        unitPrice: inventoryDefaultPrice(item),
        amount: Math.round((Number($('fQuantity').value) || 0) * inventoryDefaultPrice(item) * 100) / 100,
        receiver: $('fReceiver').value.trim() || currentReceiver(),
        note: $('fNote').value.trim(),
      };
      if (!rec.date || !Number.isFinite(rec.quantity) || rec.quantity <= 0) {
        toast('请填写日期与有效数量');
        return;
      }
      try {
        await CoffeeDB.upsertStockMovements([rec]);
        closeModal();
        await load();
        toast(state.editingId ? '记录已更新' : '记录已保存');
      } catch (err) { toast('保存失败：' + (err.message || '请重试')); }
    });
    const onStockAction = async e => {
      const edit = e.target.closest('[data-edit]');
      const del = e.target.closest('[data-del]');
      if (edit) {
        const rec = state.records.find(x => String(x.id) === edit.dataset.edit);
        if (rec) openModal(rec);
      } else if (del) {
        const rec = state.records.find(x => String(x.id) === del.dataset.del);
        if (rec && confirm(`确认删除 ${rec.date} ${rec.name} 这条出入库记录？`)) {
          try {
            await CoffeeDB.removeStockMovement(rec.id);
            await load();
            toast('记录已删除');
          } catch (err) { toast('删除失败：' + (err.message || '请重试')); }
        }
      }
    };
    $('stockRows').addEventListener('click', onStockAction);
    if ($('stockCards')) $('stockCards').addEventListener('click', onStockAction);
    $('parseBtn').addEventListener('click', handleParse);
    $('sentenceInput').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleParse(); } });
    document.querySelectorAll('[data-example]').forEach(btn => btn.addEventListener('click', () => {
      $('sentenceInput').value = btn.dataset.example;
      $('sentenceInput').focus();
    }));
    ['filterDate', 'filterType', 'filterKeyword'].forEach(id => $(id).addEventListener('input', () => { render(); syncFilterToggle(); }));
    $('clearFilterBtn').addEventListener('click', () => {
      $('filterDate').value = '';
      $('filterType').value = '';
      $('filterKeyword').value = '';
      render();
      syncFilterToggle();
    });
    $('exportBtn').addEventListener('click', exportCsv);
    initVoice();
  }

  (async function init() {
    bind();
    syncPhonePlaceholders();
    syncFilterToggle();
    try {
      window.matchMedia('(max-width: 768px)').addEventListener?.('change', syncPhonePlaceholders);
    } catch (e) { /* 旧浏览器忽略 */ }
    try {
      await CoffeeDB.requireSession?.();
      await load();
    } catch (e) {
      toast('数据读取失败：' + (e.message || '请重试'));
    }
  })();
})();
