/* 员工管理 · 权限管理：为每位员工分配可访问的功能模块（仅管理员可用） */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // 可分配模块（与侧边栏菜单一致；工作台默认对所有员工开放）
  const MODULES = [
    { key: 'dashboard', label: '工作台', fixed: true },
    { key: 'daily-stock', label: '每日出入库' },
    { key: 'inventory', label: '库存与成本' },
    { key: 'cost-management', label: '单品成本' },
    { key: 'purchase-analysis', label: '采购管理' },
    { key: 'sales-analysis', label: '商品销量分析' },
    { key: 'coupon-analysis', label: '优惠券及消费分析' },
    { key: 'order-analysis', label: '课消/吧消分析' },
    { key: 'recharge-analysis', label: '充值数据分析' },
    { key: 'coffee-card-analysis', label: '咖啡卡分析' },
    { key: 'bar-marketing-analysis', label: '吧台店庆营销分析' },
  ];
  const ASSIGNABLE_COUNT = MODULES.filter(m => !m.fixed).length;

  const state = { list: [], keyword: '', focusId: '' };

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function cardHtml(s) {
    const perms = s.permissions;
    const isAll = perms === null || perms === undefined;
    const set = new Set(isAll ? MODULES.map(m => m.key) : (Array.isArray(perms) ? perms : []));
    const enabled = [...set].filter(k => k !== 'dashboard' && MODULES.some(m => m.key === k && !m.fixed)).length;
    const statusText = s.builtin ? '固定全部权限' : (isAll ? '全部权限' : (enabled === 0 ? '仅工作台' : `已开放 ${enabled} 个模块`));
    const initial = esc((s.displayName || s.phone || '员').trim().slice(0, 1));
    const options = MODULES.map(m => {
      const checked = m.fixed || set.has(m.key);
      const locked = s.builtin || m.fixed;
      return `<label class="perm-option${checked ? ' checked' : ''}${locked ? ' locked' : ''}">
        <input type="checkbox" data-module="${m.key}"${checked ? ' checked' : ''}${locked ? ' disabled' : ''}>
        <span>${esc(m.label)}${m.fixed ? '（默认开放）' : ''}</span>
      </label>`;
    }).join('');
    const footer = s.builtin
      ? '<div class="perm-card-foot"><span class="perm-foot-note">内置管理员由服务端环境变量授权，固定拥有全部权限，不可在此调整。</span></div>'
      : `<div class="perm-card-foot">
          <span class="perm-foot-note">保存后该员工需重新登录后台，新权限立即生效；未勾选的模块菜单会被隐藏且无法打开。</span>
          <div class="perm-card-actions">
            <button class="btn" type="button" data-all="${esc(s.id)}">全部开放</button>
            <button class="btn primary" type="button" data-save="${esc(s.id)}">保存权限</button>
          </div>
        </div>`;
    return `<article class="perm-card" data-id="${esc(s.id)}">
      <div class="perm-card-head">
        <div class="perm-card-title">
          <span class="staff-avatar${s.builtin ? ' admin' : ''}">${initial}</span>
          <div><h3>${esc(s.displayName || '未命名员工')}</h3><small>${esc(s.phone || s.username || '—')} · ${s.builtin ? '内置管理员' : '普通员工'}</small></div>
        </div>
        <span class="role-badge ${s.builtin ? 'admin' : 'staff'}">${esc(statusText)}</span>
      </div>
      <div class="perm-grid">${options}</div>
      ${footer}
    </article>`;
  }

  function filtered() {
    const kw = state.keyword.trim().toLowerCase();
    if (!kw) return state.list;
    return state.list.filter(s => [s.displayName, s.phone, s.username].some(v => String(v || '').toLowerCase().includes(kw)));
  }

  function render() {
    const rows = filtered();
    $('permList').innerHTML = rows.length ? rows.map(cardHtml).join('') : '';
    $('permEmpty').hidden = rows.length > 0;
    $('permEmpty').textContent = state.list.length ? '没有匹配的员工，请调整搜索关键词' : '暂无员工，请先到「员工列表」新增员工';
    $('recordCount').textContent = `共 ${rows.length} 人`;
    if (state.focusId) {
      const card = Array.from(document.querySelectorAll('.perm-card')).find(c => c.dataset.id === state.focusId);
      if (card) {
        card.classList.add('focus');
        setTimeout(() => card.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
      }
      state.focusId = '';
    }
  }

  async function load() {
    const list = await CoffeeDB.listStaff();
    state.list = Array.isArray(list) ? list : [];
    render();
  }

  async function savePermissions(id, permissions) {
    try {
      await CoffeeDB.setStaffPermissions(id, permissions);
      await load();
      toast('权限已保存，员工重新登录后生效');
    } catch (err) {
      toast('保存失败：' + (err.message || '请重试'));
    }
  }

  function bind() {
    $('filterKeyword').addEventListener('input', e => { state.keyword = e.target.value || ''; render(); });
    $('clearFilterBtn').addEventListener('click', () => { $('filterKeyword').value = ''; state.keyword = ''; render(); });

    $('permList').addEventListener('change', e => {
      const input = e.target.closest('input[data-module]');
      if (!input) return;
      const label = input.closest('.perm-option');
      if (label) label.classList.toggle('checked', input.checked);
    });

    $('permList').addEventListener('click', async e => {
      const saveBtn = e.target.closest('[data-save]');
      const allBtn = e.target.closest('[data-all]');
      if (saveBtn) {
        const id = saveBtn.dataset.save;
        const card = saveBtn.closest('.perm-card');
        const checked = Array.from(card.querySelectorAll('input[data-module]')).filter(i => i.checked).map(i => i.dataset.module);
        const assignable = checked.filter(k => k !== 'dashboard');
        if (!assignable.length) {
          toast('请至少勾选一个模块（工作台默认开放）');
          return;
        }
        const allChecked = MODULES.every(m => checked.includes(m.key));
        saveBtn.disabled = true;
        try { await savePermissions(id, allChecked ? null : checked); }
        finally { saveBtn.disabled = false; }
      } else if (allBtn) {
        const id = allBtn.dataset.all;
        allBtn.disabled = true;
        try { await savePermissions(id, null); }
        finally { allBtn.disabled = false; }
      }
    });
  }

  (async function init() {
    bind();
    const focus = new URLSearchParams(location.search).get('id');
    if (focus) state.focusId = focus;
    try {
      await CoffeeDB.requireSession?.();
      await load();
    } catch (e) {
      toast('数据读取失败：' + (e.message || '请重试'));
    }
  })();
})();
