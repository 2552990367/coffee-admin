'use strict';

const crypto = require('node:crypto');
const { AppError, Errors } = require('./errors');

const COOKIE_NAME = 'coffee_session';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// 权限列表为 NULL 表示全部权限（管理员/环境变量账号）；数组表示仅限所列模块
function parsePermissions(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.map(String) : null;
  } catch { return null; }
}

function userPayload(row) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name || '',
    phone: row.phone || '',
    permissions: parsePermissions(row.permissions),
    // 内置管理员（服务端环境变量账号）固定拥有全部权限，可管理员工
    isAdmin: row.source === 'env',
  };
}

function createAuth(db, cfg) {
  const sessionTtlMs = cfg.auth.sessionTtlMs;

  function ensureAccount(username, password, displayName) {
    const row = db.prepare('select * from app_users where username = ?').get(username);
    const phone = /^1[3-9]\d{9}$/.test(username) ? username : null;
    if (!row) {
      db.prepare('insert into app_users(id,username,password_hash,display_name,phone,source,created_at) values(?,?,?,?,?,?,?)')
        .run(crypto.randomUUID(), username, hashPassword(password), displayName, phone, 'env', new Date().toISOString());
      return;
    }
    // 凭据来自服务端环境变量，变更密码后重启即生效
    if (!verifyPassword(password, row.password_hash)) {
      db.prepare('update app_users set password_hash = ? where id = ?').run(hashPassword(password), row.id);
    }
    // 旧库账号补齐来源标记，保证内置管理员始终拥有全部权限且不可在员工管理中被删改
    db.prepare("update app_users set source = 'env', phone = coalesce(phone, ?) where id = ?").run(phone, row.id);
  }

  function ensureUser() {
    ensureAccount(cfg.auth.username, cfg.auth.password, '咖啡馆管理员（授权）');
    const seen = new Set([cfg.auth.username]);
    for (const account of cfg.auth.extraAccounts || []) {
      if (seen.has(account.username)) continue;
      seen.add(account.username);
      ensureAccount(account.username, account.password, '授权账号');
    }
  }

  function createSession(userId) {
    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date();
    const expires = new Date(now.getTime() + sessionTtlMs);
    db.prepare('delete from sessions where expires_at < ?').run(now.toISOString());
    db.prepare('insert into sessions(token_hash,user_id,expires_at,created_at) values(?,?,?,?)')
      .run(tokenHash(token), userId, expires.toISOString(), now.toISOString());
    return { token, expires };
  }

  function setCookie(res, token, expires) {
    const attrs = [
      `${COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${Math.floor(sessionTtlMs / 1000)}`,
    ];
    if (cfg.auth.cookieSecure) attrs.push('Secure');
    res.setHeader('Set-Cookie', attrs.join('; '));
    // 会话令牌不写入响应体或日志
    void expires;
  }

  function clearCookie(res) {
    const attrs = [`${COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
    if (cfg.auth.cookieSecure) attrs.push('Secure');
    res.setHeader('Set-Cookie', attrs.join('; '));
  }

  function currentUser(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
    if (!token) return null;
    const row = db.prepare(`select u.id,u.username,u.display_name,u.phone,u.permissions,u.source,s.expires_at
      from sessions s join app_users u on u.id = s.user_id where s.token_hash = ?`).get(tokenHash(token));
    if (!row) return null;
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      db.prepare('delete from sessions where token_hash = ?').run(tokenHash(token));
      return null;
    }
    return userPayload(row);
  }

  function login(req, res, body) {
    const username = String(body?.username || '').trim();
    const password = String(body?.password || '');
    if (!username || !password || username.length > 100 || password.length > 200) {
      throw Errors.badRequest('请输入账号和密码');
    }
    const row = db.prepare('select * from app_users where username = ?').get(username);
    if (!row || !verifyPassword(password, row.password_hash)) {
      throw new AppError(401, 'INVALID_CREDENTIALS', '账号或密码不正确');
    }
    const { token, expires } = createSession(row.id);
    setCookie(res, token, expires);
    return { ok: true, user: userPayload(row) };
  }

  function logout(req, res) {
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
    if (token) db.prepare('delete from sessions where token_hash = ?').run(tokenHash(token));
    clearCookie(res);
    return { ok: true };
  }

  ensureUser();
  return { currentUser, login, logout };
}

module.exports = { createAuth, hashPassword, verifyPassword, COOKIE_NAME, parsePermissions };
