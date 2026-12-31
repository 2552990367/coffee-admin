/* 每日出入库分析（数据分析 > 每日出入库）：基于出入库流水统计趋势、排行、分类占比、异常与汇总 */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
  const round3 = n => Math.round((Number(n) || 0) * 1000) / 1000;
  const money = n => '¥' + (Number(n) || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtQty = n => String(round3(n));
  const num = n => (Number(n) || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  const PALETTE = ['#2d6cdf', '#f3a62e', '#24b7a5', '#8d6be8', '#3da8ff', '#16a47d', '#e05a5a', '#94a3b8', '#d97706'];
  const ZONE_ORDER = ['吧台库存', '厨房库存', '仓库库存', '未分区'];

  const parseDate = s => {
    const m = String(s || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
  };
  const fmtDate = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const localToday = () => { const n = new Date(); return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`; };
  const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 86400000);
  const mondayOf = dateStr => {
    const d = parseDate(dateStr);
    if (!d) return null;
    const wd = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() - (wd - 1));
    return d;
  };

  const state = {
    all: [],
    filtered: [],
    productSummary: [],
    preset: 'month',
    from: '',
    to: '',
    zone: '',
    category: '',
    product: '',
    receiver: '',
    metric: 'amount',
    gran: 'auto',
    topMetric: 'amount',
    catDim: 'zone',
    prodSort: { key: 'total', dir: -1 },
  };
  const charts = { trend: null, category: null };

  function toast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2600);
  }

  /* ---------- 数据整理 ---------- */
  function normalizeAll(movs, inv) {
    const byId = new Map();
    const byName = new Map();
    for (const it of inv || []) {
      byId.set(String(it.id), it);
      if (it.name && !byName.has(it.name)) byName.set(it.name, it);
    }
    return (movs || []).map(m => {
      const it = (m.inventoryId && byId.get(String(m.inventoryId))) || byName.get(m.name) || null;
      return {
        id: m.id,
        date: String(m.date || '').slice(0, 10),
        direction: m.direction === '出库' ? '出库' : '入库',
        name: m.name || '未命名商品',
        spec: m.spec || '',
        unit: m.unit || '',
        qty: Number(m.quantity) || 0,
        unitPrice: Number(m.unitPrice) || 0,
        amount: Number(m.amount) || 0,
        receiver: m.receiver || '未知收货人',
        note: m.note || '',
        linked: Boolean(it),
        zone: it ? (it.zone || '未分区') : '未分区',
        category: it ? (it.materialCategory || '未分类') : '未分类',
        brand: it ? (it.brand || '未填品牌') : '未填品牌',
        supplier: it ? (it.supplier || '未填供货商') : '未填供货商',
      };
    }).filter(r => r.date);
  }

  function fillSelect(el, values, allLabel) {
    const cur = el.value;
    el.innerHTML = `<option value="">${allLabel}</option>` + values.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
    el.value = values.includes(cur) ? cur : '';
    return el.value;
  }
  function fillSelects() {
    const uniq = arr => [...new Set(arr.filter(Boolean))];
    const zones = uniq(state.all.map(r => r.zone)).sort((a, b) => {
      const ia = ZONE_ORDER.indexOf(a), ib = ZONE_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b, 'zh-CN');
    });
    state.zone = fillSelect($('saZone'), zones, '全部分区');
    state.category = fillSelect($('saCategory'), uniq(state.all.map(r => r.category)).sort((a, b) => a.localeCompare(b, 'zh-CN')), '全部分类');
    state.product = fillSelect($('saProduct'), uniq(state.all.map(r => r.name)).sort((a, b) => a.localeCompare(b, 'zh-CN')), '全部商品');
    state.receiver = fillSelect($('saReceiver'), uniq(state.all.map(r => r.receiver)).sort((a, b) => a.localeCompare(b, 'zh-CN')), '全部收货人');
  }

  /* ---------- 时间范围 ---------- */
  function setPreset(key) {
    const now = new Date();
    const y = now.getFullYear(), m = now.getMonth();
    if (key === 'month') { state.from = `${y}-${pad(m + 1)}-01`; state.to = localToday(); }
    else if (key === 'lastMonth') {
      const first = new Date(y, m - 1, 1), last = new Date(y, m, 0);
      state.from = `${first.getFullYear()}-${pad(first.getMonth() + 1)}-01`;
      state.to = `${last.getFullYear()}-${pad(last.getMonth() + 1)}-${pad(last.getDate())}`;
    } else if (key === '30d') {
      const s = new Date(now); s.setDate(s.getDate() - 29);
      state.from = `${s.getFullYear()}-${pad(s.getMonth() + 1)}-${pad(s.getDate())}`;
      state.to = localToday();
    } else if (key === 'year') { state.from = `${y}-01-01`; state.to = localToday(); }
    else if (key === 'all') { state.from = ''; state.to = ''; }
    state.preset = key;
    syncRangeUi();
    apply();
  }
  function syncRangeUi() {
    $('saFrom').value = state.from;
    $('saTo').value = state.to;
    document.querySelectorAll('#saPresets button').forEach(b => b.classList.toggle('active', b.dataset.preset === state.preset));
  }

  /* ---------- 筛选 ---------- */
  function computeFiltered() {
    const { from, to, zone, category, product, receiver } = state;
    state.filtered = state.all.filter(r => (!from || r.date >= from) && (!to || r.date <= to)
      && (!zone || r.zone === zone) && (!category || r.category === category)
      && (!product || r.name === product) && (!receiver || r.receiver === receiver));
  }

  function periodDays(rows) {
    if (state.from && state.to) return Math.max(1, daysBetween(state.from, state.to) + 1);
    if (!rows.length) return 1;
    const dates = rows.map(r => r.date).sort();
    const start = state.from || dates[0];
    const end = state.to || dates[dates.length - 1];
    return Math.max(1, daysBetween(start, end) + 1);
  }

  /* ---------- 指标卡 ---------- */
  function renderKpis() {
    const rows = state.filtered;
    const inRows = rows.filter(r => r.direction === '入库');
    const outRows = rows.filter(r => r.direction === '出库');
    const sumQty = list => round3(list.reduce((a, r) => a + r.qty, 0));
    const sumAmt = list => round2(list.reduce((a, r) => a + r.amount, 0));
    const inQty = sumQty(inRows), outQty = sumQty(outRows);
    const inAmt = sumAmt(inRows), outAmt = sumAmt(outRows);
    const netAmt = round2(inAmt - outAmt), netQty = round3(inQty - outQty);
    $('kpiInAmount').textContent = money(inAmt);
    $('kpiInSub').textContent = `数量 ${fmtQty(inQty)} · ${inRows.length} 笔`;
    $('kpiOutAmount').textContent = money(outAmt);
    $('kpiOutSub').textContent = `数量 ${fmtQty(outQty)} · ${outRows.length} 笔`;
    const netEl = $('kpiNetAmount');
    netEl.textContent = money(netAmt);
    netEl.classList.toggle('neg', netAmt < 0);
    $('kpiNetSub').textContent = `数量净流入 ${fmtQty(netQty)}`;
    const days = periodDays(rows);
    $('kpiAvg').textContent = `${money(inAmt / days)} / ${money(outAmt / days)}`;
    $('kpiAvgSub').textContent = `统计 ${days} 天 · 共 ${rows.length} 笔`;
  }

  function renderSummary() {
    const rows = state.filtered;
    const inCount = rows.filter(r => r.direction === '入库').length;
    const outCount = rows.length - inCount;
    const range = `${state.from || '最早'} 至 ${state.to || '最新'}`;
    $('saSummary').textContent = `当前筛选：${range} · ${state.zone || '全部分区'} · ${state.category || '全部分类'} · ${state.product || '全部商品'} · ${state.receiver || '全部收货人'}；共 ${rows.length} 笔（入库 ${inCount} 笔 / 出库 ${outCount} 笔）`;
  }

  /* ---------- 趋势图 ---------- */
  function bucketKey(dateStr, gran) {
    if (gran === 'month') return dateStr.slice(0, 7);
    if (gran === 'week') { const d = mondayOf(dateStr); return d ? fmtDate(d) : dateStr; }
    return dateStr;
  }
  function buildBuckets(startStr, endStr, gran) {
    const keys = [], labels = [];
    const start = parseDate(startStr), end = parseDate(endStr);
    if (!start || !end || start > end) return { keys, labels };
    if (gran === 'month') {
      let y = start.getUTCFullYear(), m = start.getUTCMonth();
      const ey = end.getUTCFullYear(), em = end.getUTCMonth();
      let guard = 0;
      while ((y < ey || (y === ey && m <= em)) && guard++ < 600) {
        keys.push(`${y}-${pad(m + 1)}`); labels.push(`${y}-${pad(m + 1)}`);
        m += 1; if (m > 11) { m = 0; y += 1; }
      }
      return { keys, labels };
    }
    const step = gran === 'week' ? 7 : 1;
    let d = gran === 'week' ? mondayOf(startStr) : start;
    let guard = 0;
    while (d <= end && guard++ < 800) {
      const k = fmtDate(d);
      keys.push(k);
      labels.push(gran === 'week' ? `${k.slice(5, 7)}-${k.slice(8, 10)}周` : `${k.slice(5, 7)}-${k.slice(8, 10)}`);
      d = new Date(d.getTime() + step * 86400000);
    }
    return { keys, labels };
  }

  function renderTrend() {
    const rows = state.filtered;
    const metric = state.metric;
    const dates = rows.map(r => r.date).filter(Boolean).sort();
    let start = state.from || dates[0] || localToday();
    let end = state.to || dates[dates.length - 1] || localToday();
    if (start > end) { const t = start; start = end; end = t; }
    const span = Math.max(1, (parseDate(end) - parseDate(start)) / 86400000 + 1);
    let gran = state.gran;
    if (gran === 'auto') gran = span <= 62 ? 'day' : (span <= 186 ? 'week' : 'month');
    if (gran === 'day' && span > 400) gran = 'month';
    if (gran === 'week' && span > 1500) gran = 'month';
    const granLabel = gran === 'day' ? '日' : (gran === 'week' ? '周' : '月');
    const { keys, labels } = buildBuckets(start, end, gran);
    const map = new Map(keys.map(k => [k, { inAmt: 0, outAmt: 0, inQty: 0, outQty: 0 }]));
    for (const r of rows) {
      const b = map.get(bucketKey(r.date, gran));
      if (!b) continue;
      if (r.direction === '出库') { b.outAmt += r.amount; b.outQty += r.qty; } else { b.inAmt += r.amount; b.inQty += r.qty; }
    }
    const inData = keys.map(k => {
      const b = map.get(k);
      return metric === 'qty' ? round3(b.inQty) : round2(b.inAmt);
    });
    const outData = keys.map(k => {
      const b = map.get(k);
      return metric === 'qty' ? round3(b.outQty) : round2(b.outAmt);
    });
    $('trendNote').textContent = rows.length
      ? `按${granLabel}统计（${start} 至 ${end}，共 ${keys.length} 个${granLabel}）`
      : '当前筛选无数据';
    if (charts.trend) { charts.trend.destroy(); charts.trend = null; }
    if (typeof Chart === 'undefined') return;
    charts.trend = new Chart($('trendChart'), {
      type: 'bar',
      data: {
        labels,
        datasets: [
          { label: '入库', data: inData, backgroundColor: '#2d6cdf', borderRadius: 4, maxBarThickness: 26 },
          { label: '出库', data: outData, backgroundColor: '#f3a62e', borderRadius: 4, maxBarThickness: 26 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', align: 'end', labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { size: 12 } } },
          tooltip: {
            callbacks: {
              label: c => `${c.dataset.label}: ${metric === 'qty' ? fmtQty(c.raw) : money(c.raw)}`,
            },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 12, font: { size: 11 } } },
          y: {
            beginAtZero: true,
            grid: { color: '#eef2f7' },
            ticks: { callback: v => metric === 'qty' ? num(v) : (Math.abs(v) >= 10000 ? '¥' + round2(v / 10000) + '万' : '¥' + Number(v).toLocaleString('zh-CN')) },
          },
        },
      },
    });
  }

  /* ---------- 分类占比 ---------- */
  function renderCategory() {
    const dim = state.catDim;
    const dimLabel = { zone: '库存分区', category: '物料分类', brand: '品牌', supplier: '供货商' }[dim] || '分类';
    const keyOf = r => (dim === 'zone' ? r.zone : dim === 'category' ? r.category : dim === 'brand' ? r.brand : r.supplier) || '未填写';
    const valOf = r => (state.metric === 'qty' ? r.qty : r.amount);
    const metricLabel = state.metric === 'qty' ? '数量' : '金额';
    let dir = '入库';
    let rows = state.filtered.filter(r => r.direction === '入库');
    let total = rows.reduce((a, r) => a + valOf(r), 0);
    if (total <= 0) {
      dir = '出库';
      rows = state.filtered.filter(r => r.direction === '出库');
      total = rows.reduce((a, r) => a + valOf(r), 0);
    }
    const m = new Map();
    rows.forEach(r => { const k = keyOf(r); m.set(k, (m.get(k) || 0) + valOf(r)); });
    const items = [...m.entries()].map(([label, value]) => ({ label, value })).filter(x => x.value > 0).sort((a, b) => b.value - a.value);
    const top = items.slice(0, 8);
    const rest = items.slice(8).reduce((a, x) => a + x.value, 0);
    if (rest > 0) top.push({ label: '其他', value: rest });
    $('catNote').textContent = rows.length
      ? `按${dir}${metricLabel}占比（${dimLabel}）`
      : '当前筛选无数据';
    if (charts.category) { charts.category.destroy(); charts.category = null; }
    if (typeof Chart === 'undefined') return;
    const fmtVal = v => (state.metric === 'qty' ? fmtQty(v) : money(v));
    charts.category = new Chart($('categoryChart'), {
      type: 'doughnut',
      data: {
        labels: top.map(x => x.label),
        datasets: [{ data: top.map(x => x.value), backgroundColor: PALETTE.slice(0, top.length), borderWidth: 2, borderColor: '#fff' }],
      },
      options: {
        responsive: true, maintainAspectRatio: false, cutout: '58%',
        plugins: {
          legend: { position: 'right', labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { size: 11 }, padding: 10 } },
          tooltip: {
            callbacks: {
              label: c => {
                const pct = total > 0 ? Math.round((c.raw / total) * 1000) / 10 : 0;
                return `${c.label}: ${fmtVal(c.raw)}（${pct}%）`;
              },
            },
          },
        },
      },
    });
  }

  /* ---------- 商品 TOP 10 ---------- */
  function renderTop() {
    const metric = state.topMetric;
    const valOf = r => (metric === 'qty' ? r.qty : r.amount);
    const agg = dir => {
      const m = new Map();
      state.filtered.filter(r => r.direction === dir).forEach(r => {
        const key = `${r.name}|${r.spec}|${r.unit}`;
        const x = m.get(key) || { name: r.name, spec: r.spec, unit: r.unit, value: 0 };
        x.value += valOf(r);
        m.set(key, x);
      });
      return [...m.values()].filter(x => x.value > 0).sort((a, b) => b.value - a.value).slice(0, 10);
    };
    const listHtml = (items) => {
      if (!items.length) return '<div class="rank-empty">当前筛选下暂无数据</div>';
      const max = items[0].value || 1;
      return items.map((x, i) => `<div class="rank-row">
        <span class="rank-no${i < 3 ? ' top' : ''}">${i + 1}</span>
        <span class="rank-name" title="${esc(x.name + (x.spec ? ' ' + x.spec : ''))}">${esc(x.name)}${x.spec ? `<small>${esc(x.spec)}</small>` : ''}</span>
        <span class="rank-bar"><i style="width:${Math.max(4, Math.round((x.value / max) * 100))}%"></i></span>
        <span class="rank-val">${metric === 'qty' ? `${fmtQty(x.value)}${x.unit ? ' ' + esc(x.unit) : ''}` : money(x.value)}</span>
      </div>`).join('');
    };
    $('topInList').innerHTML = `<div class="rank-list rank-in">${listHtml(agg('入库'))}</div>`;
    $('topOutList').innerHTML = `<div class="rank-list rank-out">${listHtml(agg('出库'))}</div>`;
    $('topNote').textContent = `按${metric === 'qty' ? '数量' : '金额'}排序：入库与出库排行`;
  }

  /* ---------- 异常提醒 ---------- */
  function buildAlerts() {
    const rows = state.filtered;
    const alerts = [];
    // 1) 疑似重复录入
    const dupMap = new Map();
    for (const r of rows) {
      const k = [r.date, r.direction, r.name, r.spec, round3(r.qty), round2(r.unitPrice)].join('|');
      if (!dupMap.has(k)) dupMap.set(k, { sample: r, count: 0 });
      dupMap.get(k).count += 1;
    }
    const dups = [...dupMap.values()].filter(x => x.count > 1);
    if (dups.length) {
      alerts.push({
        level: 'warn',
        title: `疑似重复录入（${dups.length} 组）`,
        desc: '同一天、同方向、同商品、同数量、同单价的记录出现多条，请核对是否为重复录入',
        items: dups.slice(0, 12).map(x => `${x.sample.date} ${x.sample.direction} ${x.sample.name}${x.sample.spec ? ' ' + x.sample.spec : ''} ${fmtQty(x.sample.qty)}${x.sample.unit || ''} × ${x.count} 条（单价 ${money(x.sample.unitPrice)}）`),
      });
    }
    // 2) 出库数量大于入库数量
    const prodMap = new Map();
    for (const r of rows) {
      const k = `${r.name}|${r.spec}`;
      const x = prodMap.get(k) || { name: r.name, spec: r.spec, unit: r.unit, inQty: 0, outQty: 0 };
      if (r.direction === '出库') x.outQty += r.qty; else x.inQty += r.qty;
      prodMap.set(k, x);
    }
    const over = [...prodMap.values()].filter(x => x.outQty > 0 && x.outQty > x.inQty + 1e-9);
    if (over.length) {
      alerts.push({
        level: 'warn',
        title: `出库数量大于入库数量（${over.length} 个商品）`,
        desc: '当前筛选区间内出库多于入库，可能是漏录入库、消耗期初库存或录错方向',
        items: over.slice(0, 12).map(x => `${x.name}${x.spec ? ' ' + x.spec : ''}：入库 ${fmtQty(x.inQty)}${x.unit || ''}，出库 ${fmtQty(x.outQty)}${x.unit || ''}`),
      });
    }
    // 3) 零金额 / 无单价
    const zero = rows.filter(r => r.amount <= 0 || r.unitPrice <= 0);
    if (zero.length) {
      alerts.push({
        level: 'warn',
        title: `零金额 / 无单价记录（${zero.length} 条）`,
        desc: '金额为 0 通常是「库存与成本」中该商品未维护进货价，请补全进货价后重新保存记录',
        items: zero.slice(0, 12).map(r => `${r.date} ${r.direction} ${r.name}${r.spec ? ' ' + r.spec : ''} ${fmtQty(r.qty)}${r.unit || ''}：金额 ${money(r.amount)}，单价 ${money(r.unitPrice)}`),
      });
    }
    // 4) 未关联库存商品
    const unlinked = rows.filter(r => !r.linked);
    if (unlinked.length) {
      alerts.push({
        level: 'info',
        title: `未关联库存商品的记录（${unlinked.length} 条）`,
        desc: '这些记录无法归入分区 / 分类 / 品牌 / 供货商统计，建议重新选择对应库存商品',
        items: unlinked.slice(0, 12).map(r => `${r.date} ${r.direction} ${r.name} ${fmtQty(r.qty)}${r.unit || ''}`),
      });
    }
    return alerts;
  }

  function renderAlerts() {
    const alerts = buildAlerts();
    const badge = $('alertBadge');
    if (!alerts.length) {
      badge.className = 'sa-badge ok';
      badge.textContent = '未发现异常';
      $('alertList').innerHTML = '<div class="alert-ok">✓ 当前筛选范围内未发现重复录入、出库大于入库、零金额或未关联库存商品的记录。</div>';
      return;
    }
    badge.className = 'sa-badge warn';
    badge.textContent = `发现 ${alerts.length} 类异常`;
    $('alertList').innerHTML = alerts.map(a => `<div class="alert-item${a.level === 'info' ? ' info' : ''}">
      <h4>${a.level === 'info' ? 'ℹ' : '⚠'} ${esc(a.title)}</h4>
      <p class="alert-desc">${esc(a.desc)}</p>
      <ul>${a.items.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
    </div>`).join('');
  }

  /* ---------- 商品出入库汇总 ---------- */
  function buildProductSummary() {
    const m = new Map();
    for (const r of state.filtered) {
      const key = `${r.name}|${r.spec}|${r.unit}`;
      const x = m.get(key) || { key, name: r.name, spec: r.spec, unit: r.unit, inQty: 0, inAmount: 0, outQty: 0, outAmount: 0 };
      if (r.direction === '出库') { x.outQty += r.qty; x.outAmount += r.amount; } else { x.inQty += r.qty; x.inAmount += r.amount; }
      m.set(key, x);
    }
    state.productSummary = [...m.values()].map(x => {
      const inQty = round3(x.inQty), outQty = round3(x.outQty);
      const inAmount = round2(x.inAmount), outAmount = round2(x.outAmount);
      return {
        ...x, inQty, outQty, inAmount, outAmount,
        netQty: round3(inQty - outQty), netAmount: round2(inAmount - outAmount),
        total: round2(inAmount + outAmount),
      };
    });
  }

  function sortedProductSummary() {
    const { key, dir } = state.prodSort;
    const list = state.productSummary.slice();
    list.sort((a, b) => {
      const av = a[key], bv = b[key];
      const v = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv), 'zh-CN', { numeric: true });
      return v * dir || a.name.localeCompare(b.name, 'zh-CN');
    });
    return list;
  }

  function renderProductSummary() {
    document.querySelectorAll('th[data-sort]').forEach(th => {
      th.classList.toggle('asc', th.dataset.sort === state.prodSort.key && state.prodSort.dir === 1);
      th.classList.toggle('desc', th.dataset.sort === state.prodSort.key && state.prodSort.dir === -1);
    });
    const rows = sortedProductSummary();
    $('productSummaryRows').innerHTML = rows.length ? rows.map(x => `<tr>
      <td>${esc(x.name)}</td><td>${x.spec ? esc(x.spec) : '<span class="sa-dim">—</span>'}</td><td>${x.unit ? esc(x.unit) : '<span class="sa-dim">—</span>'}</td>
      <td class="num">${fmtQty(x.inQty)}</td><td class="num sa-money">${money(x.inAmount)}</td>
      <td class="num">${fmtQty(x.outQty)}</td><td class="num sa-money">${money(x.outAmount)}</td>
      <td class="num ${x.netQty < 0 ? 'sa-neg' : x.netQty > 0 ? 'sa-pos' : 'sa-dim'}">${x.netQty > 0 ? '+' : ''}${fmtQty(x.netQty)}</td>
      <td class="num ${x.netAmount < 0 ? 'sa-neg' : x.netAmount > 0 ? 'sa-pos' : 'sa-dim'}">${x.netAmount > 0 ? '+' : ''}${money(x.netAmount)}</td>
    </tr>`).join('') : '<tr><td colspan="9" class="sa-empty">当前筛选下暂无出入库记录</td></tr>';
  }

  function exportSummaryCsv() {
    const rows = sortedProductSummary();
    if (!rows.length) { toast('当前筛选下没有可导出的汇总数据'); return; }
    const header = ['商品名称', '规格', '单位', '入库数量', '入库金额', '出库数量', '出库金额', '净变动数量', '净变动金额'];
    const lines = [header.join(',')].concat(rows.map(x => [
      x.name, x.spec, x.unit, x.inQty, x.inAmount, x.outQty, x.outAmount, x.netQty, x.netAmount,
    ].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')));
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `每日出入库汇总_${state.from || '全部'}_${state.to || '全部'}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------- 收货人汇总 ---------- */
  function renderReceiverSummary() {
    const m = new Map();
    for (const r of state.filtered) {
      const key = r.receiver || '未知收货人';
      const x = m.get(key) || { receiver: key, inCount: 0, inQty: 0, inAmount: 0, outCount: 0, outQty: 0, outAmount: 0 };
      if (r.direction === '出库') { x.outCount += 1; x.outQty += r.qty; x.outAmount += r.amount; }
      else { x.inCount += 1; x.inQty += r.qty; x.inAmount += r.amount; }
      m.set(key, x);
    }
    const rows = [...m.values()].map(x => ({
      ...x,
      inQty: round3(x.inQty), outQty: round3(x.outQty),
      inAmount: round2(x.inAmount), outAmount: round2(x.outAmount),
      total: round2(x.inAmount + x.outAmount),
    })).sort((a, b) => b.total - a.total || a.receiver.localeCompare(b.receiver, 'zh-CN'));
    $('receiverCount').textContent = rows.length ? `共 ${rows.length} 位收货人` : '';
    $('receiverRows').innerHTML = rows.length ? rows.map(x => `<tr>
      <td>${esc(x.receiver)}</td>
      <td class="num">${x.inCount}</td><td class="num">${fmtQty(x.inQty)}</td><td class="num sa-money">${money(x.inAmount)}</td>
      <td class="num">${x.outCount}</td><td class="num">${fmtQty(x.outQty)}</td><td class="num sa-money">${money(x.outAmount)}</td>
      <td class="num sa-pos">${money(x.total)}</td>
    </tr>`).join('') : '<tr><td colspan="8" class="sa-empty">当前筛选下暂无出入库记录</td></tr>';
  }

  /* ---------- 主流程 ---------- */
  function apply() {
    computeFiltered();
    renderSummary();
    renderKpis();
    renderTrend();
    renderCategory();
    renderTop();
    renderAlerts();
    buildProductSummary();
    renderProductSummary();
    renderReceiverSummary();
  }

  function syncSeg(containerId, attr, value) {
    document.querySelectorAll(`#${containerId} button`).forEach(b => b.classList.toggle('active', b.dataset[attr] === value));
  }

  function bind() {
    $('saPresets').addEventListener('click', e => {
      const b = e.target.closest('button[data-preset]');
      if (!b) return;
      setPreset(b.dataset.preset);
    });
    $('saFrom').addEventListener('change', e => {
      state.from = e.target.value || '';
      state.preset = 'custom';
      document.querySelectorAll('#saPresets button').forEach(b => b.classList.remove('active'));
      apply();
    });
    $('saTo').addEventListener('change', e => {
      state.to = e.target.value || '';
      state.preset = 'custom';
      document.querySelectorAll('#saPresets button').forEach(b => b.classList.remove('active'));
      apply();
    });
    ['saZone', 'saCategory', 'saProduct', 'saReceiver'].forEach((id, idx) => {
      $(id).addEventListener('change', e => {
        const key = ['zone', 'category', 'product', 'receiver'][idx];
        state[key] = e.target.value || '';
        apply();
      });
    });
    $('saReset').addEventListener('click', () => {
      state.zone = state.category = state.product = state.receiver = '';
      ['saZone', 'saCategory', 'saProduct', 'saReceiver'].forEach(id => { $(id).value = ''; });
      setPreset('month');
      toast('已重置筛选条件');
    });
    $('trendMetric').addEventListener('click', e => {
      const b = e.target.closest('button[data-metric]');
      if (!b) return;
      state.metric = b.dataset.metric;
      syncSeg('trendMetric', 'metric', state.metric);
      apply();
    });
    $('trendGran').addEventListener('click', e => {
      const b = e.target.closest('button[data-gran]');
      if (!b) return;
      state.gran = b.dataset.gran;
      syncSeg('trendGran', 'gran', state.gran);
      apply();
    });
    $('topMetric').addEventListener('click', e => {
      const b = e.target.closest('button[data-top]');
      if (!b) return;
      state.topMetric = b.dataset.top;
      syncSeg('topMetric', 'top', state.topMetric);
      renderTop();
    });
    $('catDim').addEventListener('change', e => {
      state.catDim = e.target.value || 'zone';
      renderCategory();
    });
    document.querySelectorAll('th[data-sort]').forEach(th => th.addEventListener('click', () => {
      const key = th.dataset.sort;
      if (state.prodSort.key === key) state.prodSort.dir *= -1;
      else state.prodSort = { key, dir: key === 'name' ? 1 : -1 };
      renderProductSummary();
    }));
    $('exportSummaryBtn').addEventListener('click', exportSummaryCsv);
  }

  (async function init() {
    bind();
    try {
      await CoffeeDB.requireSession?.();
      const [movs, inv] = await Promise.all([CoffeeDB.listStockMovements(), CoffeeDB.listInventory()]);
      state.all = normalizeAll(movs, inv);
      fillSelects();
      setPreset('month');
    } catch (e) {
      document.querySelector('.main').insertAdjacentHTML('afterbegin', `<div class="negative">出入库数据读取失败：${esc(e.message || '请重试')}</div>`);
    } finally {
      $('loading').classList.add('hidden');
    }
  })();
})();
