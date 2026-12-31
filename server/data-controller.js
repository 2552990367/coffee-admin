'use strict';

const { sendJson } = require('./middleware');
const { Errors } = require('./errors');

function createDataController(cfg, auth, store) {
  const requireAuth = (req, res, next) => {
    const user = auth.currentUser(req);
    if (!user) return next(Errors.unauthorized());
    req.user = user;
    next();
  };

  const me = (req, res) => sendJson(res, 200, {
    authenticated: Boolean(auth.currentUser(req)),
    user: auth.currentUser(req),
    realDataEnabled: cfg.realData.enabled,
  });

  const login = (req, res, body) => sendJson(res, 200, auth.login(req, res, body));
  const logout = (req, res) => sendJson(res, 200, auth.logout(req, res));

  const bootstrap = (req, res) => sendJson(res, 200, store.bootstrap());

  const table = (req, res, name) => {
    const allowed = new Set(['Expenses', 'Materials', 'Products', 'Sales', 'StockMovements', 'Inventory', 'Types']);
    if (!allowed.has(name)) return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '数据表不存在' } });
    const data = store.bootstrap();
    return sendJson(res, 200, data[name]);
  };

  const report = (req, res, name) => {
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
    const result = store.mutate(String(body?.op || ''), body?.payload || {});
    sendJson(res, 200, result);
  };

  return { requireAuth, me, login, logout, bootstrap, table, report, mutate };
}

module.exports = { createDataController };
