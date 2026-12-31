'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { AppError, Errors } = require('./errors');
const { log } = require('./logger');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function requestContext(cfg) {
  return (req, res, next) => {
    const requestId = crypto.randomUUID();
    req.requestId = requestId;
    req.startTime = Date.now();
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    const origin = req.headers.origin;
    if (origin && cfg.corsOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    res.on('finish', () => {
      log('info', 'http_request', {
        requestId,
        method: req.method,
        path: req.url.split('?')[0],
        status: res.statusCode,
        durationMs: Date.now() - req.startTime,
      });
    });
    next();
  };
}

function rateLimit(maxPerMin) {
  const buckets = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.socket.remoteAddress || 'unknown';
    let bucket = buckets.get(key);
    if (!bucket || now - bucket.start > 60_000) {
      bucket = { start: now, count: 0 };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (buckets.size > 5000) {
      for (const [k, v] of buckets) if (now - v.start > 60_000) buckets.delete(k);
    }
    if (bucket.count > maxPerMin) return next(Errors.tooManyRequests());
    next();
  };
}

function readJsonBody(maxBytes) {
  return (req, res, next) => {
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', chunk => {
      if (done) return;
      size += chunk.length;
      if (size > maxBytes) {
        done = true;
        next(Errors.payloadTooLarge());
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      try {
        req.body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
        next();
      } catch {
        next(Errors.badRequest('请求格式无效，请提交 JSON 数据'));
      }
    });
    req.on('error', () => { if (!done) { done = true; next(Errors.badRequest('请求中断')); } });
  };
}

function errorHandler() {
  return (err, req, res, _next) => {
    const appError = err instanceof AppError ? err : Errors.internal();
    if (!(err instanceof AppError)) {
      log('error', 'unhandled_error', { requestId: req.requestId, name: err?.name || 'Error' });
    }
    sendJson(res, appError.status, {
      error: { code: appError.code, message: appError.message, requestId: req.requestId },
    });
  };
}

function serveStatic(publicDir) {
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      return next(Errors.badRequest('请求路径无效'));
    }
    if (pathname.includes('\0')) return next(Errors.badRequest('请求路径无效'));
    let filePath = path.resolve(publicDir, '.' + pathname);
    if (filePath !== publicDir && !filePath.startsWith(publicDir + path.sep)) {
      return next(Errors.badRequest('请求路径无效'));
    }
    fs.stat(filePath, (err, stat) => {
      if (err) return next();
      if (stat.isDirectory()) filePath = path.join(filePath, 'index.html');
      fs.readFile(filePath, (readErr, data) => {
        if (readErr) return next();
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME[ext] || 'application/octet-stream',
          'Content-Length': data.length,
          'Cache-Control': ext === '.html' || ext === '.json' ? 'no-cache' : 'public, max-age=60',
        });
        res.end(req.method === 'HEAD' ? undefined : data);
      });
    });
  };
}

module.exports = { sendJson, requestContext, rateLimit, readJsonBody, errorHandler, serveStatic };
