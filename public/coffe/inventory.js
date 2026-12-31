/* 库存管理 · 页面交互（数据来自受保护接口 /api/data/bootstrap 的 Inventory） */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const dateLocal = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  const ZONES = ['吧台库存', '厨房库存', '仓库库存'];
  const has = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  // 价格：最多 4 位小数，至少 2 位（0.5592 → 0.5592，9.9 → 9.90）
  const fmtPrice = n => {
    const v = Number(n);
    let s = v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
    const dot = s.indexOf('.');
    const dec = dot < 0 ? 0 : s.length - dot - 1;
    if (dec < 2) s = v.toFixed(2);
    return s;
  };
  const price = n => (has(n) ? `¥${fmtPrice(n)}` : '—');
  const fmtQty = n => (has(n) ? String(Math.round(Number(n) * 1000) / 1000) : '—');
  const money = n => (has(n) ? `¥${Number(n).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—');
  const dash = '<span class="dash">—</span>';

  const state = { records: [], zone: '' };

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2600);
  }

  /* ---------- 表格列定义：按分区还原盘点表的列 ---------- */
  const COLUMNS = {
    name: { label: '名称', cell: x => `<span class="inv-name">${esc(x.name)}</span>${x.barcode ? `<span class="inv-sub">条码 ${esc(x.barcode)}</span>` : ''}` },
    zone: { label: '分区', cell: x => `<span class="zone-badge" data-zone="${esc(x.zone)}">${esc(x.zone.replace('库存', ''))}</span>` },
    category: { label: '物料分类', cell: x => (x.materialCategory ? esc(x.materialCategory) : dash) },
    spec: { label: '规格', cell: x => (x.spec ? `<span class="spec-tag">${esc(x.spec)}</span>` : dash) },
    quantity: {
      label: '库存量', num: true,
      cell: x => (has(x.quantity) ? `<strong>${esc(fmtQty(x.quantity) + (x.quantityUnit || ''))}</strong>` : dash),
    },
    purchasePrice: { label: '进货价', num: true, cell: x => price(x.purchasePrice) },
    salePrice: { label: '销售价', num: true, cell: x => price(x.salePrice) },
    stockValue: { label: '库存金额', num: true, cls: 'amount', cell: x => (has(x.stockValue) ? money(x.stockValue) : dash) },
    brand: { label: '品牌', cell: x => (x.brand ? esc(x.brand) : dash) },
    supplier: { label: '供货商', cell: x => (x.supplier ? esc(x.supplier) : dash) },
    productionDate: { label: '生产日期', cell: x => (x.productionDate ? esc(x.productionDate) : dash) },
    shelfLife: { label: '保质期', cell: x => (x.shelfLife ? esc(x.shelfLife) : dash) },
    actions: {
      label: '操作', cls: 'actions',
      cell: x => `<button class="text-btn" type="button" data-edit="${esc(x.id)}">编辑</button><button class="text-btn danger" type="button" data-del="${esc(x.id)}">删除</button>`,
    },
  };
  const ZONE_COLUMNS = {
    '': ['name', 'zone', 'spec', 'quantity', 'purchasePrice', 'salePrice', 'stockValue', 'brand', 'supplier', 'actions'],
    '吧台库存': ['name', 'spec', 'quantity', 'purchasePrice', 'salePrice', 'stockValue', 'brand', 'supplier', 'productionDate', 'shelfLife', 'actions'],
    '厨房库存': ['name', 'category', 'spec', 'quantity', 'purchasePrice', 'salePrice', 'stockValue', 'brand', 'supplier', 'actions'],
    '仓库库存': ['name', 'category', 'spec', 'quantity', 'purchasePrice', 'brand', 'supplier', 'actions'],
  };
  // 各分区沿用原表列名
  const LABEL_OVERRIDE = {
    '吧台库存': { stockValue: '库存总价' },
    '厨房库存': { salePrice: '销售价（成本价）' },
  };
  const columnLabel = (zone, key) => (LABEL_OVERRIDE[zone] && LABEL_OVERRIDE[zone][key]) || COLUMNS[key].label;

  /* ---------- 数据加载 ---------- */
  let loadSeq = 0;
  async function load() {
    const seq = ++loadSeq;
    const records = await CoffeeDB.listInventory();
    if (seq !== loadSeq) return;
    state.records = records || [];
    renderFilters(true);
    render();
  }

  function inZone(x) { return !state.zone || x.zone === state.zone; }

  function renderFilters(resetSelection) {
    const scoped = state.records.filter(inZone);
    const fill = (el, values, keep) => {
      const current = keep ? el.value : '';
      el.innerHTML = '<option value="">全部</option>' + values.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
      el.value = values.includes(current) ? current : '';
    };
    const uniq = arr => [...new Set(arr.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'zh-CN'));
    fill($('filterCategory'), uniq(scoped.map(x => x.materialCategory)), !resetSelection);
    fill($('filterSupplier'), uniq(scoped.map(x => x.supplier)), !resetSelection);
  }

  function filteredRecords() {
    const kw = $('filterKeyword').value.trim().toLowerCase();
    const cat = $('filterCategory').value;
    const sup = $('filterSupplier').value;
    return state.records.filter(x => inZone(x)
      && (!cat || x.materialCategory === cat)
      && (!sup || x.supplier === sup)
      && (!kw || [x.name, x.spec, x.brand, x.supplier, x.barcode, x.materialCategory, x.description, x.minSaleQty]
        .some(v => String(v || '').toLowerCase().includes(kw))));
  }

  function renderKpis() {
    const all = state.records;
    const count = z => all.filter(x => x.zone === z).length;
    $('kpiTotal').textContent = all.length;
    $('kpiTotalSub').textContent = `吧台 ${count('吧台库存')} · 厨房 ${count('厨房库存')} · 仓库 ${count('仓库库存')}`;
    const amount = all.reduce((a, x) => a + (has(x.stockValue) ? Number(x.stockValue) : 0), 0);
    $('kpiAmount').textContent = money(amount);
    const inStock = all.filter(x => has(x.quantity) && Number(x.quantity) > 0).length;
    const outStock = all.filter(x => has(x.quantity) && Number(x.quantity) <= 0).length;
    $('kpiInStock').textContent = inStock;
    $('kpiOutStock').textContent = outStock;
    $('tabAll').textContent = all.length;
    $('tabBatai').textContent = count('吧台库存');
    $('tabChufang').textContent = count('厨房库存');
    $('tabCangku').textContent = count('仓库库存');
  }

  function render() {
    renderKpis();
    const keys = ZONE_COLUMNS[state.zone] || ZONE_COLUMNS[''];
    $('invHead').innerHTML = keys.map(k => `<th${COLUMNS[k].num ? ' class="num"' : ''}>${esc(columnLabel(state.zone, k))}</th>`).join('');
    const rows = filteredRecords();
    $('invRows').innerHTML = rows.map(x => `<tr>${keys.map(k => {
      const col = COLUMNS[k];
      const cls = [col.num ? 'num' : '', col.cls || ''].filter(Boolean).join(' ');
      return `<td${cls ? ` class="${cls}"` : ''}>${col.cell(x)}</td>`;
    }).join('')}</tr>`).join('');
    $('invEmpty').hidden = rows.length > 0;
    $('recordCount').textContent = `共 ${rows.length} 条`;
  }

  /* ---------- 弹窗表单 ---------- */
  const FIELD_MAP = {
    zone: 'fZone', name: 'fName', materialCategory: 'fCategory', barcode: 'fBarcode', spec: 'fSpec',
    minSaleQty: 'fMinSaleQty', unit: 'fUnit', quantity: 'fQuantity', quantityUnit: 'fQuantityUnit',
    purchasePrice: 'fPurchasePrice', salePrice: 'fSalePrice', stockValue: 'fStockValue',
    wholesalePrice: 'fWholesalePrice', memberPrice: 'fMemberPrice', memberDiscount: 'fMemberDiscount',
    pointsItem: 'fPointsItem', stockMax: 'fStockMax', stockMin: 'fStockMin', labelPrint: 'fLabelPrint',
    brand: 'fBrand', supplier: 'fSupplier', productionDate: 'fProductionDate', shelfLife: 'fShelfLife',
    pinyinCode: 'fPinyinCode', custom1: 'fCustom1', custom2: 'fCustom2', isWeighed: 'fIsWeighed',
    isScaled: 'fIsScaled', isCounted: 'fIsCounted', scaleCode: 'fScaleCode',
    productStatus: 'fProductStatus', description: 'fDescription', noStock: 'fNoStock',
  };
  const NUMERIC_FIELDS = new Set(['quantity', 'purchasePrice', 'salePrice', 'stockValue', 'wholesalePrice', 'stockMax', 'stockMin']);

  let editingId = null;

  function fillDatalists() {
    const uniq = arr => [...new Set(arr.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'zh-CN'));
    const setList = (id, values) => { $(id).innerHTML = values.map(v => `<option value="${esc(v)}"></option>`).join(''); };
    const rows = state.records;
    setList('invCategoryList', uniq([...rows.map(x => x.materialCategory), '冷藏食品', '乳制品', '常温食品原材料', '冷冻食品', '包材耗材', '低值易耗品']));
    setList('invSupplierList', uniq([...rows.map(x => x.supplier), '淘宝', '1688', '拼多多', '小程序', '山姆', '盒马', '沃尔玛', '小象', '私有']));
    setList('invBrandList', uniq(rows.map(x => x.brand)));
    setList('invUnitList', uniq([...rows.map(x => x.unit), '克', '个', '包', '瓶', '盒', '袋', '罐', '条', '片', '块', '颗', '根', '斤', '杯']));
  }

  function openModal(record) {
    editingId = record ? String(record.id) : null;
    fillDatalists();
    $('invModalTitle').textContent = record ? '编辑库存记录' : '新增库存记录';
    const defaults = {
      zone: state.zone || '吧台库存', name: '', materialCategory: '', barcode: '', spec: '', minSaleQty: '',
      unit: '', quantity: '', quantityUnit: '', purchasePrice: '', salePrice: '', stockValue: '',
      wholesalePrice: '', memberPrice: '否', memberDiscount: '否', pointsItem: '否', stockMax: 999999,
      stockMin: 0, labelPrint: '否', brand: '', supplier: '', productionDate: '', shelfLife: '',
      pinyinCode: '', custom1: '', custom2: '', isWeighed: '', isScaled: '', isCounted: '',
      scaleCode: '', productStatus: '', description: '', noStock: '否',
    };
    for (const [key, id] of Object.entries(FIELD_MAP)) {
      const val = record ? record[key] : defaults[key];
      $(id).value = val === null || val === undefined ? '' : val;
    }
    document.querySelector('.inv-more').open = false;
    $('invModal').classList.add('show');
    setTimeout(() => $('fName').focus(), 30);
  }

  function closeModal() {
    $('invModal').classList.remove('show');
    editingId = null;
  }

  function readForm() {
    const out = {};
    for (const [key, id] of Object.entries(FIELD_MAP)) {
      const raw = $(id).value.trim();
      if (NUMERIC_FIELDS.has(key)) out[key] = raw === '' ? null : Number(raw);
      else out[key] = raw;
    }
    return out;
  }

  /* ---------- 导出 CSV ---------- */
  function exportCsv() {
    const keys = (ZONE_COLUMNS[state.zone] || ZONE_COLUMNS['']).filter(k => k !== 'actions');
    const rows = filteredRecords();
    const cellOf = (x, k) => {
      switch (k) {
        case 'name': return x.name;
        case 'zone': return x.zone;
        case 'category': return x.materialCategory;
        case 'spec': return x.spec;
        case 'quantity': return has(x.quantity) ? `${fmtQty(x.quantity)}${x.quantityUnit || ''}` : '';
        case 'purchasePrice': return has(x.purchasePrice) ? x.purchasePrice : '';
        case 'salePrice': return has(x.salePrice) ? x.salePrice : '';
        case 'stockValue': return has(x.stockValue) ? x.stockValue : '';
        case 'brand': return x.brand;
        case 'supplier': return x.supplier;
        case 'productionDate': return x.productionDate;
        case 'shelfLife': return x.shelfLife;
        default: return '';
      }
    };
    const header = keys.map(k => columnLabel(state.zone, k));
    const lines = [header.join(',')].concat(rows.map(x => keys.map(k => `"${String(cellOf(x, k) ?? '').replace(/"/g, '""')}"`).join(',')));
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `库存管理_${state.zone || '全部'}_${dateLocal()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------- 事件绑定 ---------- */
  function bind() {
    $('zoneTabs').addEventListener('click', e => {
      const tab = e.target.closest('.zone-tab');
      if (!tab) return;
      state.zone = tab.dataset.zone || '';
      document.querySelectorAll('.zone-tab').forEach(t => t.classList.toggle('active', t === tab));
      renderFilters(false);
      render();
    });
    ['filterKeyword', 'filterCategory', 'filterSupplier'].forEach(id => {
      $(id).addEventListener('input', render);
      $(id).addEventListener('change', render);
    });
    $('clearFilterBtn').addEventListener('click', () => {
      $('filterKeyword').value = '';
      $('filterCategory').value = '';
      $('filterSupplier').value = '';
      render();
    });
    $('addBtn').addEventListener('click', () => openModal(null));
    $('invCloseBtn').addEventListener('click', closeModal);
    $('invCancelBtn').addEventListener('click', closeModal);
    $('invModal').addEventListener('click', e => { if (e.target === $('invModal')) closeModal(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('invModal').classList.contains('show')) closeModal(); });

    $('invForm').addEventListener('submit', async e => {
      e.preventDefault();
      const rec = readForm();
      if (!ZONES.includes(rec.zone)) { toast('请选择库存分区'); return; }
      if (!rec.name) { toast('请填写库存名称'); $('fName').focus(); return; }
      if (rec.quantity === null || !Number.isFinite(rec.quantity) || rec.quantity < 0) {
        toast('请填写有效的库存量（不小于 0 的数字）');
        $('fQuantity').focus();
        return;
      }
      for (const key of ['purchasePrice', 'salePrice', 'stockValue', 'wholesalePrice', 'stockMax', 'stockMin']) {
        if (rec[key] !== null && (!Number.isFinite(rec[key]) || rec[key] < 0)) {
          toast('价格 / 金额 / 上下限需填写不小于 0 的数字');
          return;
        }
      }
      const isEdit = Boolean(editingId);
      const payload = {
        ...rec,
        id: editingId || `inv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        sortOrder: isEdit ? (state.records.find(x => String(x.id) === editingId) || {}).sortOrder ?? null : null,
      };
      try {
        await CoffeeDB.upsertInventory([payload]);
        closeModal();
        await load();
        if (state.zone && state.zone !== payload.zone) {
          // 记录被改到其他分区时，若当前分区看不到它，给出提示
          toast(isEdit ? `记录已更新（分区：${payload.zone}）` : '库存记录已新增');
        } else {
          toast(isEdit ? '库存记录已更新' : '库存记录已新增');
        }
      } catch (err) {
        toast('保存失败：' + (err.message || '请重试'));
      }
    });

    $('invRows').addEventListener('click', async e => {
      const edit = e.target.closest('[data-edit]');
      const del = e.target.closest('[data-del]');
      if (edit) {
        const rec = state.records.find(x => String(x.id) === edit.dataset.edit);
        if (rec) openModal(rec);
      } else if (del) {
        const rec = state.records.find(x => String(x.id) === del.dataset.del);
        if (rec && confirm(`确认删除「${rec.name}」这条库存记录？删除后不可恢复。`)) {
          try {
            await CoffeeDB.removeInventory(rec.id);
            await load();
            toast('库存记录已删除');
          } catch (err) {
            toast('删除失败：' + (err.message || '请重试'));
          }
        }
      }
    });
    $('exportBtn').addEventListener('click', exportCsv);
  }

  (async function init() {
    bind();
    try {
      await CoffeeDB.requireSession?.();
      await load();
    } catch (e) {
      toast('数据读取失败：' + (e.message || '请重试'));
    }
  })();
})();
