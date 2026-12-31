/* 员工管理 · 员工列表（数据来自受保护接口 /api/data/bootstrap 的 Staff / Roles） */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PHONE_RE = /^1[3-9]\d{9}$/;

  // 模块权限中文名（与「权限管理」页面保持一致）
  const MODULE_LABELS = {
    dashboard: '工作台', 'daily-stock': '每日出入库', inventory: '库存与成本', 'cost-management': '单品成本',
    'purchase-analysis': '采购管理', 'sales-analysis': '商品销量分析', 'coupon-analysis': '优惠券及消费分析',
    'order-analysis': '课消/吧消分析', 'recharge-analysis': '充值数据分析', 'coffee-card-analysis': '咖啡卡分析',
    'bar-marketing-analysis': '吧台店庆营销分析', staff: '员工管理',
  };
  const ROLE_KPI = { super_admin: 'kpiRoleSuper', admin: 'kpiRoleAdmin', barista: 'kpiRoleBarista', teacher: 'kpiRoleTeacher' };

  const state = { list: [], roles: [], keyword: '', roleFilter: '' };
  let editingId = null;

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 3000);
  }

  const fmtDate = iso => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };

  const assignableRoles = () => state.roles.filter(r => !r.fixed && r.key !== 'super_admin');

  function permSummary(s) {
    if (s.builtin || s.role === 'super_admin') return '<span class="perm-all">全部权限（超级管理员）</span>';
    const list = Array.isArray(s.permissions) ? s.permissions : [];
    const names = list.filter(k => k !== 'dashboard').map(k => MODULE_LABELS[k] || k);
    if (!names.length) return '<span class="perm-tag">仅工作台</span>';
    if (names.length === Object.keys(MODULE_LABELS).length - 1) return '<span class="perm-all">全部权限</span>';
    const show = names.slice(0, 4);
    const more = names.length - show.length;
    return `<div class="perm-tags">${show.map(n => `<span class="perm-tag">${esc(n)}</span>`).join('')}${more > 0 ? `<span class="perm-tag more">+${more}</span>` : ''}</div>`;
  }

  function filtered() {
    const kw = state.keyword.trim().toLowerCase();
    return state.list.filter(s => (!state.roleFilter || s.role === state.roleFilter)
      && (!kw || [s.displayName, s.phone, s.username, s.roleName].some(v => String(v || '').toLowerCase().includes(kw))));
  }

  function renderKpis() {
    const all = state.list;
    const admins = all.filter(s => s.builtin).length;
    $('kpiStaffTotal').textContent = all.length;
    $('kpiStaffSub').textContent = `内置管理员 ${admins} · 普通员工 ${all.length - admins}`;
    for (const [role, id] of Object.entries(ROLE_KPI)) {
      $(id).textContent = all.filter(s => s.role === role).length;
    }
  }

  function render() {
    renderKpis();
    const rows = filtered();
    $('staffRows').innerHTML = rows.map(s => {
      const initial = esc((s.displayName || s.phone || '员').trim().slice(0, 1));
      const actions = s.builtin
        ? '<span class="lock-tag">内置账号不可修改</span>'
        : `<button class="text-btn" type="button" data-edit="${esc(s.id)}">编辑</button><a class="text-btn" href="permissions.html?role=${encodeURIComponent(s.role)}">角色权限</a><button class="text-btn danger" type="button" data-del="${esc(s.id)}">删除</button>`;
      return `<tr>
        <td><div class="staff-name"><span class="staff-avatar${s.builtin ? ' admin' : ''}">${initial}</span><span class="staff-name-text"><strong>${esc(s.displayName || '未命名员工')}</strong><small>${s.builtin ? '服务端环境变量授权' : '后台员工账号'}</small></span></div></td>
        <td><span class="staff-phone">${esc(s.phone || s.username || '—')}</span></td>
        <td><span class="role-badge role-${esc(s.role)}">${esc(s.roleName || '')}</span></td>
        <td>${permSummary(s)}</td>
        <td><span class="staff-date">${esc(fmtDate(s.createdAt))}</span></td>
        <td class="actions">${actions}</td>
      </tr>`;
    }).join('');
    $('staffEmpty').hidden = rows.length > 0;
    $('recordCount').textContent = `共 ${rows.length} 人`;
  }

  function fillRoleSelects() {
    const roles = state.roles;
    // 筛选下拉：全部角色
    const filter = $('filterRole');
    const currentFilter = filter.value;
    filter.innerHTML = '<option value="">全部</option>' + roles.map(r => `<option value="${esc(r.key)}">${esc(r.name)}</option>`).join('');
    filter.value = roles.some(r => r.key === currentFilter) ? currentFilter : '';
    state.roleFilter = filter.value;
    // 表单角色下拉：仅可分配角色（管理员 / 吧台 / 老师）
    const select = $('fStaffRole');
    const current = select.value;
    select.innerHTML = assignableRoles().map(r => `<option value="${esc(r.key)}">${esc(r.name)}</option>`).join('');
    if (assignableRoles().some(r => r.key === current)) select.value = current;
  }

  async function load() {
    const [list, roles] = await Promise.all([CoffeeDB.listStaff(), CoffeeDB.listRoles()]);
    state.list = Array.isArray(list) ? list : [];
    state.roles = Array.isArray(roles) ? roles : [];
    fillRoleSelects();
    render();
  }

  /* ---------- 新增 / 编辑弹窗 ---------- */
  function openModal(record) {
    editingId = record ? String(record.id) : null;
    fillRoleSelects();
    $('staffModalTitle').textContent = record ? '编辑员工' : '新增员工';
    $('fStaffName').value = record ? (record.displayName || '') : '';
    $('fStaffPhone').value = record ? (record.phone || record.username || '') : '';
    $('fStaffPassword').value = '';
    const roles = assignableRoles();
    const roleKey = record && roles.some(r => r.key === record.role) ? record.role : (roles.some(r => r.key === 'barista') ? 'barista' : (roles[0] && roles[0].key) || '');
    $('fStaffRole').value = roleKey;
    const label = $('fStaffPasswordLabel');
    const pwdHint = $('fStaffPasswordHint');
    if (record) {
      label.innerHTML = '登录密码（不修改请留空）';
      $('fStaffPassword').placeholder = '留空表示保持原密码不变';
      pwdHint.textContent = '如需重置密码，请输入新密码（至少 6 位）；修改角色或手机号后员工需重新登录';
    } else {
      label.innerHTML = '登录密码 <span class="req">*</span>';
      $('fStaffPassword').placeholder = '至少 6 位';
      pwdHint.textContent = '员工使用「手机号 + 密码」登录后台，请设置后告知员工';
    }
    $('staffModal').classList.add('show');
    setTimeout(() => $('fStaffName').focus(), 30);
  }

  function closeModal() {
    $('staffModal').classList.remove('show');
    editingId = null;
  }

  function bind() {
    $('filterKeyword').addEventListener('input', e => { state.keyword = e.target.value || ''; render(); });
    $('filterRole').addEventListener('change', e => { state.roleFilter = e.target.value || ''; render(); });
    $('clearFilterBtn').addEventListener('click', () => {
      $('filterKeyword').value = '';
      $('filterRole').value = '';
      state.keyword = '';
      state.roleFilter = '';
      render();
    });
    $('addBtn').addEventListener('click', () => openModal(null));
    $('staffCloseBtn').addEventListener('click', closeModal);
    $('staffCancelBtn').addEventListener('click', closeModal);
    $('staffModal').addEventListener('click', e => { if (e.target === $('staffModal')) closeModal(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('staffModal').classList.contains('show')) closeModal(); });

    $('staffForm').addEventListener('submit', async e => {
      e.preventDefault();
      const displayName = $('fStaffName').value.trim();
      const phone = $('fStaffPhone').value.trim();
      const role = $('fStaffRole').value;
      const password = $('fStaffPassword').value;
      if (!displayName) { toast('请填写员工名称'); $('fStaffName').focus(); return; }
      if (!PHONE_RE.test(phone)) { toast('请填写正确的 11 位手机号'); $('fStaffPhone').focus(); return; }
      if (!assignableRoles().some(r => r.key === role)) { toast('请选择角色（管理员 / 吧台 / 老师）'); $('fStaffRole').focus(); return; }
      if (!editingId && !password) { toast('请填写登录密码'); $('fStaffPassword').focus(); return; }
      if (password && password.length < 6) { toast('密码长度至少 6 位'); $('fStaffPassword').focus(); return; }
      const payload = { displayName, phone, role, password };
      const isEdit = Boolean(editingId);
      if (isEdit) payload.id = editingId;
      const btn = e.target.querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;
      try {
        await CoffeeDB.saveStaff(payload);
        closeModal();
        await load();
        const roleName = (state.roles.find(r => r.key === role) || {}).name || role;
        toast(isEdit ? `员工信息已更新（角色：${roleName}）` : `员工「${displayName}」已新增，登录账号：${phone}（${roleName}）`);
      } catch (err) {
        toast('保存失败：' + (err.message || '请重试'));
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $('staffRows').addEventListener('click', async e => {
      const edit = e.target.closest('[data-edit]');
      const del = e.target.closest('[data-del]');
      if (edit) {
        const rec = state.list.find(x => String(x.id) === edit.dataset.edit);
        if (rec) openModal(rec);
      } else if (del) {
        const rec = state.list.find(x => String(x.id) === del.dataset.del);
        if (!rec) return;
        if (!confirm(`确认删除员工「${rec.displayName || rec.phone}」？删除后该手机号将无法登录后台，且操作不可恢复。`)) return;
        try {
          await CoffeeDB.removeStaff(rec.id);
          await load();
          toast('员工已删除');
        } catch (err) {
          toast('删除失败：' + (err.message || '请重试'));
        }
      }
    });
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
