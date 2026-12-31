/* 员工管理 · 权限管理：按角色（超级管理员 / 管理员 / 吧台 / 老师）设置可访问模块 */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // 可分配的模块（与侧边栏菜单一致；工作台固定开放）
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
    { key: 'staff', label: '员工管理' },
  ];
  const ASSIGNABLE_COUNT = MODULES.filter(m => !m.fixed).length;

  const state = { roles: [], staff: [], keyword: '', focusKey: '' };

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 3200);
  }

  function cardHtml(role) {
    const fixed = Boolean(role.fixed) || role.key === 'super_admin';
    const perms = fixed ? MODULES.map(m => m.key) : (Array.isArray(role.permissions) ? role.permissions : []);
    const set = new Set(perms);
    const enabled = [...set].filter(k => k !== 'dashboard' && MODULES.some(m => m.key === k && !m.fixed)).length;
    const statusText = fixed
      ? '固定全部权限'
      : (enabled >= ASSIGNABLE_COUNT ? '全部权限' : (enabled === 0 ? '仅工作台' : `已开放 ${enabled} 个模块`));
    const members = state.staff.filter(s => s.role === role.key);
    const memberNames = members.slice(0, 8).map(s => s.displayName || s.phone).filter(Boolean);
    const memberText = members.length
      ? `当前员工（${members.length} 人）：${memberNames.join('、')}${members.length > memberNames.length ? ' 等' : ''}`
      : '当前暂无员工使用该角色';
    const options = MODULES.map(m => {
      const checked = fixed || m.fixed || set.has(m.key);
      const locked = fixed || m.fixed;
      return `<label class="perm-option${checked ? ' checked' : ''}${locked ? ' locked' : ''}">
        <input type="checkbox" data-module="${m.key}"${checked ? ' checked' : ''}${locked ? ' disabled' : ''}>
        <span>${esc(m.label)}${m.fixed ? '（默认开放）' : ''}</span>
      </label>`;
    }).join('');
    const footer = fixed
      ? '<div class="perm-card-foot"><span class="perm-foot-note">超级管理员为内置管理员账号（服务端环境变量授权），固定拥有全部权限，不可在此调整或删除。</span></div>'
      : `<div class="perm-card-foot">
          <span class="perm-foot-note">保存后该角色下的员工需重新登录后台，新权限立即生效；未勾选的模块菜单会被隐藏且无法打开。</span>
          <div class="perm-card-actions">
            <button class="btn" type="button" data-all="${esc(role.key)}">全部开放</button>
            <button class="btn primary" type="button" data-save="${esc(role.key)}">保存权限</button>
          </div>
        </div>`;
    return `<article class="perm-card" data-role="${esc(role.key)}">
      <div class="perm-card-head">
        <div class="perm-card-title">
          <span class="perm-role-icon role-${esc(role.key)}">${esc((role.name || '角').trim().slice(0, 1))}</span>
          <div><h3>${esc(role.name || role.key)} <span class="role-badge role-${esc(role.key)}">${esc(statusText)}</span> <small class="perm-role-count">${esc(memberText)}</small></h3></div>
        </div>
      </div>
      <p class="perm-role-desc">${esc(role.description || '')}</p>
      <div class="perm-grid">${options}</div>
      ${footer}
    </article>`;
  }

  function filtered() {
    const kw = state.keyword.trim().toLowerCase();
    if (!kw) return state.roles;
    return state.roles.filter(r => [r.name, r.key, r.description].some(v => String(v || '').toLowerCase().includes(kw)));
  }

  function render() {
    const rows = filtered();
    $('permList').innerHTML = rows.length ? rows.map(cardHtml).join('') : '';
    $('permEmpty').hidden = rows.length > 0;
    $('permEmpty').textContent = state.roles.length ? '没有匹配的角色，请调整搜索关键词' : '暂无角色数据';
    $('recordCount').textContent = `共 ${rows.length} 个角色 · ${state.staff.length} 名员工`;
    if (state.focusKey) {
      const card = Array.from(document.querySelectorAll('.perm-card')).find(c => c.dataset.role === state.focusKey);
      if (card) {
        card.classList.add('focus');
        setTimeout(() => card.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
      }
      state.focusKey = '';
    }
  }

  async function load() {
    const [roles, staff] = await Promise.all([CoffeeDB.listRoles(), CoffeeDB.listStaff()]);
    state.roles = Array.isArray(roles) ? roles : [];
    state.staff = Array.isArray(staff) ? staff : [];
    render();
  }

  async function saveRole(key, permissions) {
    try {
      await CoffeeDB.saveRolePermissions(key, permissions);
      await load();
      const role = state.roles.find(r => r.key === key) || { name: key };
      toast(`「${role.name}」权限已保存，该角色员工重新登录后生效`);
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
        const key = saveBtn.dataset.save;
        const card = saveBtn.closest('.perm-card');
        const checked = Array.from(card.querySelectorAll('input[data-module]')).filter(i => i.checked).map(i => i.dataset.module);
        const assignable = checked.filter(k => k !== 'dashboard');
        if (!assignable.length) {
          toast('请至少勾选一个模块（工作台默认开放）');
          return;
        }
        saveBtn.disabled = true;
        try { await saveRole(key, checked); } finally { saveBtn.disabled = false; }
      } else if (allBtn) {
        const key = allBtn.dataset.all;
        allBtn.disabled = true;
        try { await saveRole(key, MODULES.map(m => m.key)); } finally { allBtn.disabled = false; }
      }
    });
  }

  (async function init() {
    bind();
    const focus = new URLSearchParams(location.search).get('role');
    if (focus) state.focusKey = focus;
    try {
      await CoffeeDB.requireSession?.();
      await load();
    } catch (e) {
      toast('数据读取失败：' + (e.message || '请重试'));
    }
  })();
})();
