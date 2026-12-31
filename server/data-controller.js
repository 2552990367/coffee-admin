'use strict';

const { sendJson } = require('./middleware');
const { Errors } = require('./errors');
const {
  TABLE_MODULES, OP_MODULES, REPORT_MODULES, BOOTSTRAP_KEYS,
  canAny, assertModules, moduleLabel,
} = require('./permissions');

const TABLES = new Set(['Expenses', 'Materials', 'Products', 'Sales', 'StockMovements', 'Inventory', 'Types', 'Staff', 'Roles']);

function createDataController(cfg, auth, store) {
  const requireAuth = (req, res, next) => {
    const user = auth.currentUser(req);
    if (!user) return next(Errors.unauthorized());
    req.user = user;
    next();
  };

  const me = (req, res) => {
    const user = auth.currentUser(req);
    sendJson(res, 200, {
      authenticated: Boolean(user),
      user,
      realDataEnabled: cfg.realData.enabled,
    });
  };

  const login = (req, res, body) => sendJson(res, 200, auth.login(req, res, body));
  const logout = (req, res) => sendJson(res, 200, auth.logout(req, res));

  // 按当前员工权限裁剪 bootstrap 数据，避免未授权模块的数据被下发
  const filterBootstrap = (data, user) => {
    const out = { ...data };
    for (const [key, modules] of BOOTSTRAP_KEYS) {
      if (!canAny(user, modules)) out[key] = [];
    }
    return out;
  };

  const labelOf = modules => (Array.isArray(modules) && modules.length
    ? modules.map(moduleLabel).join(' / ') : '');
  const assert = (user, modules) => assertModules(user, modules || [], labelOf(modules));

  const bootstrap = (req, res) => sendJson(res, 200, filterBootstrap(store.bootstrap(), req.user));

  const table = (req, res, name) => {
    if (!TABLES.has(name)) return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '数据表不存在' } });
    assert(req.user, TABLE_MODULES[name]);
    const data = store.bootstrap();
    return sendJson(res, 200, data[name]);
  };

  const report = (req, res, name) => {
    assert(req.user, REPORT_MODULES[name]);
    const raw = store.getReport(name);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(raw),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(raw);
  };

  const mutate = (req, res, body) => {
    const op = String(body?.op || '');
    if (OP_MODULES[op]) assert(req.user, OP_MODULES[op]);
    // 传入当前登录用户，供服务端强制「收货人=当前登录人」等字段约束
    const result = store.mutate(op, body?.payload || {}, req.user);
    sendJson(res, 200, result);
  };

  return { requireAuth, me, login, logout, bootstrap, table, report, mutate };
}

module.exports = { createDataController };
