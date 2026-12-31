/* 员工管理 · 员工列表（数据来自受保护接口 /api/data/bootstrap 的 Staff，仅管理员可用） */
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
    'bar-marketing-analysis': '吧台店庆营销分析',
  };
  const MODULE_KEYS = Object.keys(MODULE_LABELS);

  const state = { list: [], keyword: '' };
  let editingId = null;

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2800);
  }

  const fmtDate = iso => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };

  function permSummary(s) {
    if (s.builtin) return '<span class="perm-all">全部权限（内置管理员）</span>';
    const perms = s.permissions;
    if (perms === null || perms === undefined) return '<span class="perm-all">全部权限</span>';
    const list = Array.isArray(perms) ? perms : [];
    const names = list.filter(k => k !== 'dashboard').map(k => MODULE_LABELS[k] || k);
    if (!names.length) return '<span class="perm-tag">仅工作台</span>';
    const show = names.slice(0, 4);
    const more = names.length - show.length;
    return `<div class="perm-tags">${show.map(n => `<span class="perm-tag">${esc(n)}</span>`).join('')}${more > 0 ? `<span class="perm-tag more">+${more}</span>` : ''}</div>`;
  }

  function filtered() {
    const kw = state.keyword.trim().toLowerCase();
    if (!kw) return state.list;
    return state.list.filter(s => [s.displayName, s.phone, s.username].some(v => String(v || '').toLowerCase().includes(kw)));
  }

  function renderKpis() {
    const all = state.list;
    const admins = all.filter(s => s.builtin).length;
    const normal = all.length - admins;
    const limited = all.filter(s => !s.builtin && Array.isArray(s.permissions) && s.permissions.length < MODULE_KEYS.length).length;
    $('kpiStaffTotal').textContent = all.length;
    $('kpiStaffSub').textContent = `内置管理员 ${admins} · 普通员工 ${normal}`;
    $('kpiAdmin').textContent = admins;
    $('kpiNormal').textContent = normal;
    $('kpiLimited').textContent = limited;
  }

  function render() {
    renderKpis();
    const rows = filtered();
    $('staffRows').innerHTML = rows.map(s => {
      const initial = esc((s.displayName || s.phone || '员').trim().slice(0, 1));
      const actions = s.builtin
        ? '<span class="lock-tag">内置账号不可修改</span>'
        : `<button class="text-btn" type="button" data-edit="${esc(s.id)}">编辑</button><a class="text-btn" href="permissions.html?id=${encodeURIComponent(s.id)}">权限</a><button class="text-btn danger" type="button" data-del="${esc(s.id)}">删除</button>`;
      return `<tr>
        <td><div class="staff-name"><span class="staff-avatar${s.builtin ? ' admin' : ''}">${initial}</span><span class="staff-name-text"><strong>${esc(s.displayName || '未命名员工')}</strong><small>${s.builtin ? '服务端环境变量授权' : '后台员工账号'}</small></span></div></td>
        <td><span class="staff-phone">${esc(s.phone || s.username || '—')}</span></td>
        <td>${permSummary(s)}</td>
        <td><span class="role-badge ${s.builtin ? 'admin' : 'staff'}">${s.builtin ? '内置管理员' : '普通员工'}</span></td>
        <td><span class="staff-date">${esc(fmtDate(s.createdAt))}</span></td>
        <td class="actions">${actions}</td>
      </tr>`;
    }).join('');
    $('staffEmpty').hidden = rows.length > 0;
    $('recordCount').textContent = `共 ${rows.length} 人`;
  }

  async function load() {
    const list = await CoffeeDB.listStaff();
    state.list = Array.isArray(list) ? list : [];
    render();
  }

  /* ---------- 新增 / 编辑弹窗 ---------- */
  function openModal(record) {
    editingId = record ? String(record.id) : null;
    $('staffModalTitle').textContent = record ? '编辑员工' : '新增员工';
    $('fStaffName').value = record ? (record.displayName || '') : '';
    $('fStaffPhone').value = record ? (record.phone || record.username || '') : '';
    $('fStaffPassword').value = '';
    const pwdHint = $('fStaffPasswordHint');
    const label = $('fStaffPasswordLabel');
    if (record) {
      label.innerHTML = '登录密码（不修改请留空）';
      $('fStaffPassword').placeholder = '留空表示保持原密码不变';
      pwdHint.textContent = '如需重置密码，请输入新密码（至少 6 位）；修改手机号后需使用新手机号登录';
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
    $('clearFilterBtn').addEventListener('click', () => { $('filterKeyword').value = ''; state.keyword = ''; render(); });
    $('addBtn').addEventListener('click', () => openModal(null));
    $('staffCloseBtn').addEventListener('click', closeModal);
    $('staffCancelBtn').addEventListener('click', closeModal);
    $('staffModal').addEventListener('click', e => { if (e.target === $('staffModal')) closeModal(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('staffModal').classList.contains('show')) closeModal(); });

    $('staffForm').addEventListener('submit', async e => {
      e.preventDefault();
      const displayName = $('fStaffName').value.trim();
      const phone = $('fStaffPhone').value.trim();
      const password = $('fStaffPassword').value;
      if (!displayName) { toast('请填写员工名称'); $('fStaffName').focus(); return; }
      if (!PHONE_RE.test(phone)) { toast('请填写正确的 11 位手机号'); $('fStaffPhone').focus(); return; }
      if (!editingId && !password) { toast('请填写登录密码'); $('fStaffPassword').focus(); return; }
      if (password && password.length < 6) { toast('密码长度至少 6 位'); $('fStaffPassword').focus(); return; }
      const payload = { displayName, phone, password };
      const isEdit = Boolean(editingId);
      if (isEdit) payload.id = editingId;
      const btn = e.target.querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;
      try {
        await CoffeeDB.saveStaff(payload);
        closeModal();
        await load();
        toast(isEdit ? '员工信息已更新' : `员工「${displayName}」已新增，登录账号：${phone}`);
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
