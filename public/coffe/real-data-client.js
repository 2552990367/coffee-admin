(function () {
  'use strict';

  // 真实数据客户端：保持原有页面设计与业务逻辑不变，仅将数据来源切换到需登录的受保护接口
  // 报表原始 JSON 不放在 public/ 目录，全部通过 /api/reports/<name> 获取
  const API = '/api';

  // 未登录时锁定页面：除登录层外的页面内容一律不可见，避免未授权时展示背面内容
  (function installAuthLock() {
    document.documentElement.setAttribute('data-coffee-locked', '1');
    const style = document.createElement('style');
    style.textContent = 'html[data-coffee-locked="1"]{overflow:hidden}html[data-coffee-locked="1"] body > :not(.rd-mask){visibility:hidden!important}';
    (document.head || document.documentElement).appendChild(style);
  })();

  function lockPage() { document.documentElement.setAttribute('data-coffee-locked', '1'); }
  function unlockPage() { document.documentElement.removeAttribute('data-coffee-locked'); }

  const STATE = window.__COFFEE_REAL_DATA = {
    enabled: false,
    authenticated: false,
    mode: 'demo',
    user: null,
    bootstrap: null,
  };

  const REPORT_FILES = new Set([
    'bar-marketing-analysis.json',
    'bar-marketing-v2.json',
    'coffee-cards.json',
    'coupon-analysis.json',
    'order-analysis-2025.json',
    'recharge-records.json',
    'sample-expenses.json',
    'sample-sales.json',
  ]);

  const originalFetch = window.fetch.bind(window);
  let loginResolve = null;
  let loginOverlay = null;
  let realDb = null;
  let logoutBtn = null;

  // 顶部统一展示当前登录的手机号/账号（即登录用户名）
  function renderTopUser() {
    const header = document.querySelector('header.topbar');
    if (!header) return;
    const actions = header.querySelector('.top-actions');
    const host = actions || header;
    if (actions) header.querySelectorAll(':scope > .top-icon').forEach(el => el.remove());
    let chip = host.querySelector('.user-chip');
    if (!chip) {
      chip = document.createElement('span');
      chip.className = 'user-chip';
      host.insertBefore(chip, host.firstChild);
    }
    const name = STATE.user && (STATE.user.username || STATE.user.displayName);
    if (name) chip.textContent = name;
    chip.title = name ? `当前登录账号：${name}` : '当前登录账号';
  }

  // 右上角「退出登录」按钮：登录后出现，点击注销并回到登录层
  function ensureLogoutButton() {
    if (logoutBtn && document.body && document.body.contains(logoutBtn)) return logoutBtn;
    if (!document.body) return null;
    const header = document.querySelector('header.topbar');
    if (!header) return null;
    let actions = header.querySelector('.top-actions');
    if (!actions) {
      actions = document.createElement('div');
      actions.className = 'top-actions';
      header.querySelectorAll(':scope > .user-chip, :scope > .top-icon').forEach(el => actions.appendChild(el));
      header.appendChild(actions);
    }
    if (!document.getElementById('rd-logout-style')) {
      const st = document.createElement('style');
      st.id = 'rd-logout-style';
      st.textContent = '.rd-logout{height:38px;padding:0 16px;margin:0;border:1px solid #e7edf5;border-radius:12px;background:#fff;color:#334153;font:600 13px/1 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;cursor:pointer;white-space:nowrap;box-shadow:0 3px 12px rgba(54,95,137,.06);transition:all .15s ease}.rd-logout:hover{color:#dc2626;border-color:#fecaca;background:#fff5f5}.rd-logout:disabled{opacity:.6;cursor:wait}';
      (document.head || document.documentElement).appendChild(st);
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rd-logout';
    btn.textContent = '退出登录';
    btn.title = '退出当前账号';
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = '正在退出…';
      try {
        await originalFetch(apiUrl(`${API}/auth/logout`), { method: 'POST', credentials: 'same-origin' });
      } catch (e) { /* 即使请求失败也回到登录层 */ }
      try { sessionStorage.removeItem('wb_demo_mode'); } catch (e) {}
      location.replace(location.pathname);
    });
    actions.appendChild(btn);
    logoutBtn = btn;
    return btn;
  }

  // 在线预览平台要求同源请求携带 sharecode，统一附加到所有数据接口
  function apiUrl(path) {
    let sc = '';
    try { sc = sessionStorage.getItem('wb_sharecode') || new URLSearchParams(location.search).get('sharecode') || ''; } catch {}
    if (!sc) return path;
    return path + (path.includes('?') ? '&' : '?') + 'sharecode=' + encodeURIComponent(sc);
  }

  // 在 config.js 同步创建本地演示数据层之前先占位，消除页面初始化竞态
  window.CoffeeDB = new Proxy({}, {
    get(_target, prop) {
      if (prop === '__isRealDataProxy') return true;
      return (...args) => (async () => {
        if (window.__realDataInitPromise) await window.__realDataInitPromise;
        const db = STATE.enabled ? realDb : window.__demoCoffeeDB;
        if (!db || typeof db[prop] !== 'function') throw new Error(`数据接口不可用：${String(prop)}`);
        return db[prop](...args);
      })();
    },
  });

  function apiFetch(url, options) {
    return originalFetch(url, Object.assign({ credentials: 'same-origin' }, options || {}))
      .then(async res => {
        if (res.status === 401 && STATE.enabled && STATE.mode === 'real') {
          STATE.authenticated = false;
          showLogin('登录状态已过期，请重新登录');
          await waitForLogin();
          return apiFetch(url, options);
        }
        return res;
      });
  }

  function waitForLogin() {
    return new Promise(resolve => { loginResolve = resolve; });
  }

  function applyMode() {
    document.documentElement.setAttribute('data-coffee-data-mode', STATE.mode);
  }

  function showLogin(message) {
    lockPage();
    applyMode();
    if (loginOverlay) {
      if (message) loginOverlay.querySelector('.rd-err').textContent = message;
      loginOverlay.style.display = 'flex';
      return;
    }
    const style = document.createElement('style');
    style.textContent = `
      .rd-mask{position:fixed;inset:0;z-index:99999;background:linear-gradient(135deg,#eef6ff 0,#f7f9fd 45%,#f4f7fc 100%);display:flex;align-items:center;justify-content:center;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
      .rd-card{width:360px;max-width:calc(100vw - 32px);background:#fff;border-radius:14px;box-shadow:0 24px 60px rgba(15,23,42,.25);padding:28px 28px 24px;color:#1e293b}
      .rd-title{font-size:18px;font-weight:700;margin:0 0 6px;color:#0f172a}
      .rd-desc{font-size:12px;line-height:1.6;color:#64748b;margin:0 0 18px}
      .rd-label{display:block;font-size:12px;font-weight:600;color:#475569;margin:0 0 6px}
      .rd-input{width:100%;box-sizing:border-box;height:38px;border:1px solid #cbd5e1;border-radius:8px;padding:0 12px;font-size:14px;outline:none;margin-bottom:14px}
      .rd-input:focus{border-color:#2d6cdf;box-shadow:0 0 0 3px rgba(45,108,223,.12)}
      .rd-btn{width:100%;height:40px;border:0;border-radius:8px;background:#2d6cdf;color:#fff;font-size:14px;font-weight:600;cursor:pointer}
      .rd-btn:hover{background:#2258b8}
      .rd-btn:disabled{opacity:.6;cursor:wait}
      .rd-err{min-height:18px;margin:0 0 4px;font-size:12px;color:#dc2626}
    `;
    document.head.appendChild(style);

    const mask = document.createElement('div');
    mask.className = 'rd-mask';
    mask.innerHTML = `<div class="rd-card" role="dialog" aria-modal="true" aria-label="登录后台">
      <h2 class="rd-title">日出咖啡馆管理端</h2>
      <p class="rd-desc">请输入账号密码登录后台</p>
      <label class="rd-label" for="rd-user">账号</label><input class="rd-input" id="rd-user" autocomplete="username" placeholder="请输入账号">
      <label class="rd-label" for="rd-pass">密码</label><input class="rd-input" id="rd-pass" type="password" autocomplete="current-password" placeholder="请输入密码">
      <p class="rd-err"></p>
      <button class="rd-btn" type="button">登录后台</button>
    </div>`;
    document.body.appendChild(mask);
    loginOverlay = mask;

    const userInput = mask.querySelector('#rd-user');
    const passInput = mask.querySelector('#rd-pass');
    const errEl = mask.querySelector('.rd-err');
    const btn = mask.querySelector('.rd-btn');
    const submit = async () => {
      errEl.textContent = '';
      btn.disabled = true;
      btn.textContent = '正在登录…';
      try {
        const res = await apiFetch(apiUrl(`${API}/auth/login`), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: userInput.value.trim(), password: passInput.value }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error?.message || '登录失败');
        STATE.authenticated = true;
        STATE.user = json.user;
        STATE.mode = 'real';
        await loadBootstrap();
        mask.style.display = 'none';
        renderTopUser();
        unlockPage();
        ensureLogoutButton();
        if (loginResolve) { const fn = loginResolve; loginResolve = null; fn(); }
      } catch (e) {
        errEl.textContent = e.message || '登录失败，请重试';
      } finally {
        btn.disabled = false;
        btn.textContent = '登录后台';
      }
    };
    btn.addEventListener('click', submit);
    passInput.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
    userInput.addEventListener('keydown', e => { if (e.key === 'Enter') passInput.focus(); });
    if (message) errEl.textContent = message;
    userInput.focus();
  }

  async function loadBootstrap() {
    const res = await apiFetch(apiUrl(`${API}/data/bootstrap`));
    if (!res.ok) throw new Error('真实数据读取失败');
    STATE.bootstrap = await res.json();
    STATE.mode = 'real';
    applyMode();
    if (realDb && typeof realDb.__syncCache === 'function') realDb.__syncCache();
  }

  function installRealCoffeeDb() {
    const cache = {
      Expenses: [], Materials: [], Products: [], Sales: [], StockMovements: [], Inventory: [], Types: [],
    };
    let readyPromise = null;

    const syncCache = () => {
      if (!STATE.bootstrap) return;
      Object.assign(cache, {
        Expenses: STATE.bootstrap.Expenses || [],
        Materials: STATE.bootstrap.Materials || [],
        Products: STATE.bootstrap.Products || [],
        Sales: STATE.bootstrap.Sales || [],
        StockMovements: STATE.bootstrap.StockMovements || [],
        Inventory: STATE.bootstrap.Inventory || [],
        Types: STATE.bootstrap.Types || [],
      });
    };

    const ensureReady = () => {
      if (!readyPromise) readyPromise = (async () => {
        if (!STATE.authenticated) {
          showLogin();
          await waitForLogin();
        }
        if (!STATE.bootstrap) await loadBootstrap();
        syncCache();
      })();
      return readyPromise;
    };

    const mutate = async (op, payload) => {
      await ensureReady();
      const res = await apiFetch(apiUrl(`${API}/data/mutate`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op, payload }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error?.message || '数据保存失败');
      return json;
    };

    const mapOp = {
      upsertExpenses: 'Expenses', replaceExpenses: 'Expenses',
      upsertMaterials: 'Materials', upsertProducts: 'Products', replaceSales: 'Sales',
    };

    const db = {
      requireSession: async () => { await ensureReady(); return true; },
      listExpenses: async () => { await ensureReady(); return cache.Expenses.slice(); },
      listMaterials: async () => { await ensureReady(); return cache.Materials.slice(); },
      listProducts: async () => { await ensureReady(); return cache.Products.slice(); },
      listSales: async () => { await ensureReady(); return cache.Sales.slice(); },
      listStockMovements: async () => { await ensureReady(); return cache.StockMovements.slice(); },
      upsertStockMovements: async rows => { await mutate('upsertStockMovements', { records: rows }); await loadBootstrap(); return rows; },
      removeStockMovement: async id => { await mutate('removeStockMovement', { id }); await loadBootstrap(); },
      listInventory: async () => { await ensureReady(); return cache.Inventory.slice(); },
      upsertInventory: async rows => { await mutate('upsertInventory', { records: rows }); await loadBootstrap(); return rows; },
      removeInventory: async id => { await mutate('removeInventory', { id }); await loadBootstrap(); },
      listTypes: async () => { await ensureReady(); return cache.Types; },
      upsertExpenses: async rows => { await mutate('upsertExpenses', { records: rows }); await loadBootstrap(); return rows; },
      saveExpense: async row => { await mutate('saveExpense', { record: row }); await loadBootstrap(); return row; },
      removeExpense: async id => { await mutate('removeExpense', { id }); await loadBootstrap(); },
      replaceExpenses: async rows => { await mutate('replaceExpenses', { records: rows }); await loadBootstrap(); return rows; },
      replaceTypes: async tree => { await mutate('replaceTypes', { records: tree }); await loadBootstrap(); return tree; },
      upsertMaterials: async rows => { await mutate('upsertMaterials', { records: rows }); await loadBootstrap(); },
      removeMaterial: async id => { await mutate('removeMaterial', { id }); await loadBootstrap(); },
      upsertProducts: async rows => { await mutate('upsertProducts', { records: rows }); await loadBootstrap(); },
      removeProduct: async id => { await mutate('removeProduct', { id }); await loadBootstrap(); },
      replaceSales: async rows => { await mutate('replaceSales', { records: rows }); await loadBootstrap(); return rows.length; },
      resetPreview: async () => { await ensureReady(); },
      clearPreview: async () => { await ensureReady(); },
      getBootstrap: async () => { await ensureReady(); return STATE.bootstrap; },
      __syncCache: syncCache,
    };
    realDb = db;
    // 页面脚本可能直接调用 CoffeeDB.list*，启动时先触发 ready 流程
    ensureReady().catch(() => {});
  }

  window.__realDataInitPromise = (async function initCoffeeRealData() {
    if (new URLSearchParams(location.search).has('logout')) {
      await originalFetch(apiUrl(`${API}/auth/logout`), { method: 'POST', credentials: 'same-origin' }).catch(() => {});
      sessionStorage.removeItem('wb_demo_mode');
      const url = new URL(location.href);
      url.searchParams.delete('logout');
      location.replace(url.toString());
      return;
    }
    let info;
    try {
      const res = await originalFetch(apiUrl(`${API}/auth/me`), { credentials: 'same-origin' });
      if (!res.ok) { unlockPage(); return; }
      info = await res.json();
    } catch {
      unlockPage();
      return;
    }
    if (!info?.realDataEnabled) {
      STATE.mode = 'demo';
      applyMode();
      unlockPage();
      return;
    }
    STATE.enabled = true;
    STATE.mode = 'real';
    STATE.authenticated = Boolean(info.authenticated);
    STATE.user = info.user || null;
    if (STATE.authenticated) {
      const mountLogout = () => {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ensureLogoutButton, { once: true });
        else ensureLogoutButton();
      };
      try { await loadBootstrap(); renderTopUser(); unlockPage(); mountLogout(); }
      catch {
        STATE.authenticated = false;
        showLogin('真实数据加载失败，请重新登录');
      }
    }
    if (STATE.enabled) {
      installRealCoffeeDb();
    }
  })();

  // 树形侧边菜单：点击父分类展开 / 收起子项
  (function bindSidebarGroups() {
    const bind = () => {
      document.querySelectorAll('.nav-group-title').forEach(btn => {
        if (btn.__treeBound) return;
        btn.__treeBound = true;
        btn.addEventListener('click', () => {
          const group = btn.closest('.nav-group');
          if (!group) return;
          const collapsed = group.classList.toggle('collapsed');
          btn.setAttribute('aria-expanded', String(!collapsed));
        });
      });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind, { once: true });
    else bind();
  })();

  // 拦截前端对 data/*.json 的只读请求，转为受登录保护的接口
  window.fetch = function (input, init) {
    const urlStr = typeof input === 'string' ? input : (input && input.url) || '';
    let parsed;
    try { parsed = new URL(urlStr, location.href); } catch { return originalFetch(input, init); }
    if (parsed.origin !== location.origin) return originalFetch(input, init);
    const m = parsed.pathname.match(/\/data\/([A-Za-z0-9._-]+\.json)$/);
    if (!m) return originalFetch(input, init);
    const file = m[1];
    if (!REPORT_FILES.has(file)) return originalFetch(input, init);
    // 等待鉴权判定完成后再决定走受保护接口还是演示数据，避免首屏竞态
    return (async () => {
      if (window.__realDataInitPromise) await window.__realDataInitPromise;
      if (!STATE.enabled || STATE.mode !== 'real') return originalFetch(input, init);
      // 报表与业务表存在重叠，支出明细以业务表为准，避免合并累加
      const target = file === 'sample-expenses.json'
        ? apiUrl(`${API}/data/table/Expenses`)
        : apiUrl(`${API}/reports/${file}`);
      return apiFetch(target, init);
    })();
  };
})();
