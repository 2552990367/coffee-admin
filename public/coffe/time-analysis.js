(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const money = n => '¥' + Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const buckets = [['凌晨 00:00—06:59', 0, 6], ['早间 07:00—09:59', 7, 9], ['上午 10:00—11:59', 10, 11], ['午间 12:00—13:59', 12, 13], ['下午 14:00—16:59', 14, 16], ['晚间 17:00—19:59', 17, 19], ['夜间 20:00—23:59', 20, 23]];
  const selected = id => [...$(id).selectedOptions].map(x => x.value);
  let chart;
  function filtered() {
    const months = selected('#monthFilter'), departments = selected('#departmentFilter'), stores = selected('#storeFilter');
    return (window.__ORDER_DETAILS || []).filter(row => (!months.length || months.includes(row.month)) && (!departments.length || departments.includes(row.department)) && (!stores.length || stores.includes(row.store)));
  }
  function bucketIndex(hour) { return buckets.findIndex(([, start, end]) => hour >= start && hour <= end); }
  function render() {
    const rows = filtered(), totals = buckets.map(() => ({ '全店': 0, '吧台': 0, '课程': 0 }));
    const products = buckets.map(() => new Map());
    rows.forEach(row => {
      const hour = Number(String(row.date || '').slice(11, 13));
      const index = bucketIndex(hour); if (index < 0) return;
      const paid = Number(row.paid || 0);
      totals[index]['全店'] += paid; totals[index][row.department] = (totals[index][row.department] || 0) + paid;
      const name = row.productName || '未注明商品';
      const entry = products[index].get(name) || { name, amount: 0, quantity: 0, departments: new Set() };
      entry.amount += paid; entry.quantity += Number(row.items?.reduce((sum, item) => sum + Number(item.quantity || 0), 0) || 0); entry.departments.add(row.department); products[index].set(name, entry);
    });
    const actualTotal = totals.reduce((sum, row) => sum + row['全店'], 0);
    const allTotal = actualTotal || 1;
    const host = document.querySelector('.customer-panel'); if (!host) return;
    let panel = $('#timeAnalysisPanel');
    if (!panel) { panel = document.createElement('section'); panel.id = 'timeAnalysisPanel'; panel.className = 'panel time-analysis-panel'; host.parentNode.insertBefore(panel, host); }
    panel.innerHTML = `<header><div><h2>时段消费分析</h2><p>按当前筛选条件统计；占比为该时段金额占当前筛选总实付金额</p></div><span class="time-analysis-total">当前总实付 ${money(actualTotal)}</span></header><div class="time-chart-box"><canvas id="timeShareChart"></canvas></div><div class="time-rank-head"><h3>不同时段消费商品排行</h3><span>按商品实付金额排序，展示前5名</span></div><div class="time-rank-grid">${products.map((map, index) => { const list = [...map.values()].sort((a, b) => b.amount - a.amount).slice(0, 5); return `<article class="time-rank-card"><h4>${buckets[index][0]}</h4>${list.length ? list.map((item, i) => `<div class="time-rank-row"><b>${i + 1}</b><span>${item.name}<small>${[...item.departments].join(' / ')} · ${item.quantity ? item.quantity.toLocaleString() + '件' : ''}</small></span><strong>${money(item.amount)}</strong></div>`).join('') : '<p class="time-empty">当前筛选无消费</p>'}</article>`; }).join('')}</div>`;
    if (typeof Chart === 'undefined') return;
    chart?.destroy();
    const colors = { '全店': '#246bce', '吧台': '#f59e0b', '课程': '#8064d9' };
    chart = new Chart($('#timeShareChart'), { type: 'bar', data: { labels: buckets.map(x => x[0].split(' ')[0]), datasets: ['全店', '吧台', '课程'].map(name => ({ label: name, data: totals.map(row => row[name] / allTotal * 100), backgroundColor: colors[name], borderRadius: 5 })) }, options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'top' }, tooltip: { backgroundColor: '#fff', titleColor: '#1e2b3f', bodyColor: '#334155', borderColor: '#dfe6ef', borderWidth: 1, callbacks: { label: context => `${context.dataset.label}：${context.raw.toFixed(1)}%（${money(totals[context.dataIndex][context.dataset.label])}）` } } }, scales: { y: { beginAtZero: true, max: 100, ticks: { callback: value => value + '%' }, title: { display: true, text: '金额占比' } } } } });
  }
  const css = document.createElement('style'); css.textContent = `.time-analysis-panel header{display:flex;justify-content:space-between;align-items:center;gap:14px}.time-analysis-total{padding:8px 12px;border-radius:20px;background:#edf5ff;color:#145dc5;font-weight:700;font-size:13px}.time-chart-box{height:320px;margin:4px 0 18px}.time-rank-head{display:flex;align-items:baseline;gap:12px;border-top:1px solid #e7edf4;padding-top:18px}.time-rank-head h3{margin:0;font-size:16px}.time-rank-head span{color:#7b889a;font-size:12px}.time-rank-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-top:13px}.time-rank-card{padding:13px;border:1px solid #e5ebf3;border-radius:11px;background:#fbfdff;min-width:0}.time-rank-card h4{margin:0 0 10px;color:#23466d;font-size:14px}.time-rank-row{display:grid;grid-template-columns:20px minmax(0,1fr) auto;gap:6px;align-items:start;padding:8px 0;border-bottom:1px solid #edf1f5;font-size:12px}.time-rank-row:last-child{border-bottom:0}.time-rank-row>b{color:#8a98aa}.time-rank-row span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.time-rank-row span small{display:block;color:#8a96a7;font-size:10px;margin-top:3px;white-space:normal}.time-rank-row strong{color:#1d5eb9;font-size:12px;white-space:nowrap}.time-empty{color:#99a6b6;font-size:12px;margin:18px 0}@media(max-width:1100px){.time-rank-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:650px){.time-analysis-panel header{align-items:flex-start;flex-direction:column}.time-rank-grid{grid-template-columns:1fr}.time-chart-box{height:270px}}`; document.head.appendChild(css);
  let previous = '';
  function watch() { const signature = JSON.stringify([selected('#monthFilter'), selected('#departmentFilter'), selected('#storeFilter')]); if (signature !== previous) { previous = signature; render(); } }
  const ready = setInterval(() => { if (window.__ORDER_DETAILS && $('#monthFilter')) { clearInterval(ready); render(); setInterval(watch, 600); } }, 150);
})();
