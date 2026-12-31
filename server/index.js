'use strict';

const http = require('node:http');
const { loadConfig } = require('./config');
const { createBaiduOcrService } = require('./baidu-ocr-service');
const { createBaiduSpeechService } = require('./baidu-speech-service');
const { createLocalSpeechService } = require('./local-speech-service');
const { createOcrController } = require('./ocr-controller');
const { createSpeechController } = require('./speech-controller');
const { createDataStore } = require('./data-store');
const { createAuth } = require('./auth');
const { createDataController } = require('./data-controller');
const {
  sendJson, requestContext, rateLimit, readJsonBody, errorHandler, serveStatic,
} = require('./middleware');
const { log } = require('./logger');

function createServer(cfg) {
  const service = createBaiduOcrService(cfg.ocr);
  const ocrController = createOcrController(cfg, service);
  // 语音识别引擎：优先百度短语音（配置了密钥时）；否则使用服务器本地离线模型（SenseVoice）
  let speechService = createBaiduSpeechService(cfg.speech);
  if (!speechService.enabled) {
    const localSpeech = createLocalSpeechService(cfg.speech);
    if (localSpeech.enabled) speechService = localSpeech;
  }
  const speechController = createSpeechController(cfg, speechService);
  const speechLimit = rateLimit(cfg.speech.rateLimitPerMin);
  const ctx = requestContext(cfg);
  const ocrLimit = rateLimit(cfg.ocr.rateLimitPerMin);
  const ocrJsonBody = readJsonBody(cfg.ocr.maxBodyBytes);
  const staticFiles = serveStatic(cfg.publicDir);
  const onError = errorHandler();

  let dataController = null;
  if (cfg.realData.enabled) {
    const store = createDataStore(cfg.realData.dbPath);
    const auth = createAuth(store.db, cfg);
    dataController = createDataController(cfg, auth, store);
  }
  const loginLimit = rateLimit(cfg.auth.loginRateLimitPerMin);
  const dataJsonBody = readJsonBody(cfg.realData.maxBodyBytes);

  const server = http.createServer((req, res) => {
    ctx(req, res, err => {
      if (err) return onError(err, req, res, () => {});
      const url = new URL(req.url, 'http://localhost');
      const pathname = url.pathname;

      if ((pathname === '/' || pathname === '/index.html') && req.method === 'GET') {
        res.writeHead(302, { Location: '/coffe/' + url.search, 'Cache-Control': 'no-store' });
        res.end();
        return;
      }

      if (pathname === '/health' || pathname === '/ready') {
        return sendJson(res, 200, {
          ok: true,
          service: 'coffee-admin',
          ocrEnabled: service.enabled,
          speechEnabled: speechService.enabled,
          speechEngine: speechService.enabled ? (speechService.engine || 'baidu') : 'none',
          realDataEnabled: Boolean(dataController),
          uptimeSec: Math.round(process.uptime()),
        });
      }
      if (pathname === '/api/ocr/config' && req.method === 'GET') {
        return ocrController.getConfig(req, res);
      }
      if (pathname === '/api/ocr' && req.method === 'POST') {
        return ocrLimit(req, res, err2 => {
          if (err2) return onError(err2, req, res, () => {});
          ocrJsonBody(req, res, err3 => {
            if (err3) return onError(err3, req, res, () => {});
            ocrController.recognize(req, res, err4 => {
              if (err4) return onError(err4, req, res, () => {});
              sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '接口不存在' } });
            });
          });
        });
      }

      // 语音识别：查询可用性（公开） + 提交音频识别（需登录，未登录时由 dataController 返回 401）
      if (pathname === '/api/speech/config' && req.method === 'GET') {
        return speechController.getConfig(req, res);
      }
      if (pathname === '/api/speech' && req.method === 'POST') {
        const runSpeech = () => speechLimit(req, res, err2 => {
          if (err2) return onError(err2, req, res, () => {});
          dataJsonBody(req, res, err3 => {
            if (err3) return onError(err3, req, res, () => {});
            Promise.resolve()
              .then(() => speechController.recognize(req, res, req.body))
              .catch(e => onError(e, req, res, () => {}));
          });
        });
        return dataController
          ? dataController.requireAuth(req, res, err2 => {
            if (err2) return onError(err2, req, res, () => {});
            runSpeech();
          })
          : runSpeech();
      }

      if (pathname.startsWith('/api/') && dataController) {
        if (pathname === '/api/auth/me' && req.method === 'GET') {
          return dataController.me(req, res);
        }
        if (pathname === '/api/auth/login' && req.method === 'POST') {
          return loginLimit(req, res, err2 => {
            if (err2) return onError(err2, req, res, () => {});
            dataJsonBody(req, res, err3 => {
              if (err3) return onError(err3, req, res, () => {});
              try {
                dataController.login(req, res, req.body);
              } catch (e) { onError(e, req, res, () => {}); }
            });
          });
        }
        if (pathname === '/api/auth/logout' && req.method === 'POST') {
          return dataController.logout(req, res);
        }
        if (pathname === '/api/data/bootstrap' && req.method === 'GET') {
          return dataController.requireAuth(req, res, err2 => {
            if (err2) return onError(err2, req, res, () => {});
            try { dataController.bootstrap(req, res); } catch (e) { onError(e, req, res, () => {}); }
          });
        }
        const tableMatch = pathname.match(/^\/api\/data\/table\/([A-Za-z]+)$/);
        if (tableMatch && req.method === 'GET') {
          return dataController.requireAuth(req, res, err2 => {
            if (err2) return onError(err2, req, res, () => {});
            try { dataController.table(req, res, tableMatch[1]); } catch (e) { onError(e, req, res, () => {}); }
          });
        }
        if (pathname === '/api/data/mutate' && req.method === 'POST') {
          return dataController.requireAuth(req, res, err2 => {
            if (err2) return onError(err2, req, res, () => {});
            dataJsonBody(req, res, err3 => {
              if (err3) return onError(err3, req, res, () => {});
              try { dataController.mutate(req, res, req.body); } catch (e) { onError(e, req, res, () => {}); }
            });
          });
        }
        const reportMatch = pathname.match(/^\/api\/reports\/([A-Za-z0-9._-]+\.json)$/);
        if (reportMatch && req.method === 'GET') {
          return dataController.requireAuth(req, res, err2 => {
            if (err2) return onError(err2, req, res, () => {});
            try { dataController.report(req, res, reportMatch[1]); } catch (e) { onError(e, req, res, () => {}); }
          });
        }
      }
      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '接口不存在' } });
      }
      staticFiles(req, res, err5 => {
        if (err5) return onError(err5, req, res, () => {});
        sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '页面不存在' } });
      });
    });
  });

  return { server, service };
}

function main() {
  let cfg;
  try {
    cfg = loadConfig();
  } catch (err) {
    process.stderr.write(JSON.stringify({ ts: new Date().toISOString(), level: 'fatal', event: 'config_invalid', message: err.message }) + '\n');
    process.exit(1);
  }
  const { server } = createServer(cfg);
  server.listen(cfg.port, cfg.host, () => {
    log('info', 'server_started', {
      port: cfg.port,
      host: cfg.host,
      ocr: cfg.ocr.enabled ? `baidu:${cfg.ocr.model}` : 'local-fallback',
      realData: cfg.realData.enabled ? 'enabled(auth-required)' : 'disabled',
    });
    process.stdout.write(`server started on port ${cfg.port}\n`);
  });

  const shutdown = () => {
    server.close(() => {
      log('info', 'server_stopped');
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (require.main === module) main();
module.exports = { createServer, main };
