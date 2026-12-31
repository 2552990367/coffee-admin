(() => {
  'use strict';
  let records = [], filtered = [], charts = [], sort = { key: 'principal_amount', dir: -1 };
  const $ = s => document.querySelector(s);
  const money = n => '¥' + Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const num = n => Number(n || 0).toLocaleString('zh-CN');
  const val = id => $(id).value;
  const storeName = s => String(s || '').includes('粤海') ? '粤海店' : String(s || '').includes('华侨城') ? '华侨城店' : (s || '其他');
  function classify(r) { const p = Number(r.principal_amount || r.balance_change || 0); return p < 1888 ? '吧台' : '课程'; }
  function norm(r) {
    return {
      ...r,
      year: String(r.recharged_at || '').slice(0, 4),
      month: String(r.recharged_at || '').slice(0, 7),
      store: storeName(r.store_name),
      department: classify(r),
      principal: Number(r.principal_amount || r.balance_change || 0),
      bonus: Number(r.bonus_amount || 0),
    };
  }
  function options(id, vals, allLabel) {
    $(id).innerHTML = `<option value="">${allLabel}</option>` + vals.sort().map(v => `<option value="${v}">${v}</option>`).join('');
  }
  function apply() {
    const ys = val('#yearFilter'), ss = val('#storeFilter'), ds = val('#departmentFilter');
    const q = $('#keyword').value.trim().toLowerCase();
    filtered = records.filter(r => (!ys || r.year === ys) && (!ss || r.store === ss) && (!ds || r.department === ds)
      && (!q || `${r.customer_name || ''}${r.phone || ''}`.toLowerCase().includes(q)));
    $('#filterSummary').textContent = `当前筛选：年份 ${ys || '全部'}；门店 ${ss || '全部'}；部门 ${ds || '全部'}；共 ${filtered.length} 笔`;
    render();
  }
  function aggregate(rows, key) {
    const m = new Map();
    rows.forEach(r => {
      const k = key(r);
      const x = m.get(k) || { label: k, records: 0, customers: new Set(), principal: 0, bonus: 0 };
      x.records++;
      if (r.phone) x.customers.add(r.phone);
      x.principal += r.principal;
      x.bonus += r.bonus;
      m.set(k, x);
    });
    return [...m.values()].map(x => ({ ...x, customers: x.customers.size, average: x.records ? x.principal / x.records : 0 }));
  }
  function render() {
    const p = filtered.reduce((a, r) => a + r.principal, 0);
    const b = filtered.reduce((a, r) => a + r.bonus, 0);
    const bar = filtered.filter(r => r.department === '吧台').reduce((a, r) => a + r.principal, 0);
    const course = filtered.filter(r => r.department === '课程').reduce((a, r) => a + r.principal, 0);
    $('#recordCount').textContent = num(filtered.length);
    $('#principalTotal').textContent = money(p);
    $('#bonusTotal').textContent = money(b);
    $('#barTotal').textContent = money(bar);
    $('#courseTotal').textContent = money(course);
    $('#customerCount').textContent = num(new Set(filtered.map(r => r.phone).filter(Boolean)).size);

    const dims = aggregate(filtered, r => `${r.store} · ${r.department}`);
    $('#dimensionRows').innerHTML = dims.length
      ? dims.map(x => `<tr><td>${x.label}</td><td>${num(x.records)}</td><td>${num(x.customers)}</td><td class="money">${money(x.principal)}</td><td>${money(x.bonus)}</td><td>${money(x.average)}</td></tr>`).join('')
      : '<tr><td colspan="6" class="empty">没有符合条件的数据</td></tr>';

    let rows = [...filtered].sort((a, b) => {
      const av = a[sort.key] ?? '', bv = b[sort.key] ?? '';
      const v = typeof av === 'number' ? av - bv : String(av).localeCompare(String(bv), 'zh-CN', { numeric: true });
      return v * sort.dir;
    });
    $('#detailRows').innerHTML = rows.slice(0, 300).map(r => `<tr><td>${String(r.recharged_at || '').replace('T', ' ').slice(0, 16)}</td><td>${r.customer_name || '-'}</td><td>${r.phone || '-'}</td><td>${r.store}</td><td><span class="${r.department === '吧台' ? 'dept-bar' : 'dept-course'}">${r.department}</span></td><td class="money">${money(r.principal)}</td><td>${money(r.bonus)}</td><td>${r.transaction_note || r.card_name || '-'}</td></tr>`).join('')
      || '<tr><td colspan="8" class="empty">没有符合条件的数据</td></tr>';
    $('#detailCount').textContent = `共 ${num(rows.length)} 条`;

    charts.forEach(c => c.destroy());
    const months = aggregate(filtered, r => r.month).sort((a, b) => a.label.localeCompare(b.label));
    charts.push(new Chart($('#monthChart'), {
      type: 'bar',
      data: {
        labels: months.map(x => x.label),
        datasets: [
          { label: '本金变动', data: months.map(x => x.principal), backgroundColor: '#2d6cdf' },
          { label: '赠送金', data: months.map(x => x.bonus), backgroundColor: '#f3a62e' },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { tooltip: { callbacks: { label: c => `${c.dataset.label}: ${money(c.raw)}` } } },
        scales: { y: { beginAtZero: true, ticks: { callback: v => '¥' + Number(v).toLocaleString() } } },
      },
    }));
    const stores = aggregate(filtered, r => `${r.store}·${r.department}`);
    charts.push(new Chart($('#storeChart'), {
      type: 'doughnut',
      data: {
        labels: stores.map(x => x.label),
        datasets: [{ data: stores.map(x => x.principal), backgroundColor: ['#2d6cdf', '#24b7a5', '#8d6be8', '#f3a62e'] }],
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { tooltip: { callbacks: { label: c => `${c.label}: ${money(c.raw)}` } } } },
    }));
  }
  async function init() {
    try {
      const d = await fetch('data/recharge-records.json?v=20260924h').then(r => r.json());
      records = (d.records || []).map(norm);
      options('#yearFilter', [...new Set(records.map(r => r.year))], '全部年份');
      options('#storeFilter', [...new Set(records.map(r => r.store))], '全部门店');
      ['#yearFilter', '#storeFilter', '#departmentFilter'].forEach(id => $(id).addEventListener('change', apply));
      $('#keyword').addEventListener('input', apply);
      $('#resetFilter').onclick = () => {
        ['#yearFilter', '#storeFilter', '#departmentFilter'].forEach(id => { $(id).value = ''; });
        $('#keyword').value = '';
        apply();
      };
      document.querySelectorAll('th[data-detail]').forEach(th => {
        th.onclick = () => { sort.key = th.dataset.detail; sort.dir *= -1; apply(); };
      });
      apply();
    } catch (e) {
      $('.main').insertAdjacentHTML('afterbegin', `<div class="negative">充值数据读取失败：${e.message}</div>`);
    } finally {
      $('#loading').classList.add('hidden');
    }
  }
  init();
})();
