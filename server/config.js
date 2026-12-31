'use strict';

const fs = require('node:fs');
const path = require('node:path');

// 仅从服务端 .env 或进程环境变量读取密钥，已存在的环境变量优先
function loadDotEnv(env, file) {
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!m || m[1].startsWith('#')) continue;
      let val = m[2];
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
      if (env[m[1]] === undefined) env[m[1]] = val;
    }
  } catch {
    // .env 不存在时忽略
  }
}

function intEnv(env, name, fallback, min, max) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`环境变量 ${name} 必须是 ${min}~${max} 之间的整数`);
  }
  return n;
}

function loadConfig(env = process.env) {
  loadDotEnv(env, path.resolve(__dirname, '..', '.env'));
  const port = intEnv(env, 'PORT', 3000, 1, 65535);
  const host = env.HOST || '0.0.0.0';
  const clean = v => (/^(your_|changeme|placeholder)/i.test((v || '').trim()) ? '' : (v || '').trim());
  const apiKey = clean(env.BAIDU_OCR_API_KEY);
  const secretKey = clean(env.BAIDU_OCR_SECRET_KEY);

  if (Boolean(apiKey) !== Boolean(secretKey)) {
    throw new Error('BAIDU_OCR_API_KEY 与 BAIDU_OCR_SECRET_KEY 必须同时配置或同时留空');
  }

  const endpoint = (env.BAIDU_OCR_ENDPOINT || 'accurate').trim();
  const allowedEndpoints = new Set(['accurate', 'accurate_basic', 'general', 'general_basic']);
  if (!allowedEndpoints.has(endpoint)) {
    throw new Error(`BAIDU_OCR_ENDPOINT 仅支持 ${[...allowedEndpoints].join(', ')}`);
  }
  const baseUrl = (env.BAIDU_OCR_BASE_URL || 'https://aip.baidubce.com').trim().replace(/\/$/, '');
  if (!/^https:\/\//.test(baseUrl) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(baseUrl)) {
    throw new Error('BAIDU_OCR_BASE_URL 必须使用 HTTPS（仅本机测试允许 http://127.0.0.1）');
  }

  // 语音识别（百度短语音）：未配置时前端自动退回浏览器语音识别 / 键盘语音
  const speechKey = clean(env.BAIDU_SPEECH_API_KEY);
  const speechSecret = clean(env.BAIDU_SPEECH_SECRET_KEY);
  if (Boolean(speechKey) !== Boolean(speechSecret)) {
    throw new Error('BAIDU_SPEECH_API_KEY 与 BAIDU_SPEECH_SECRET_KEY 必须同时配置或同时留空');
  }

  const corsOrigins = (env.CORS_ORIGINS || '')
    .split(',').map(x => x.trim()).filter(Boolean);
  if (corsOrigins.includes('*')) {
    throw new Error('CORS_ORIGINS 禁止使用通配符，必须列出显式来源');
  }

  const rootDir = require('node:path').resolve(__dirname, '..');
  const realDataEnabled = String(env.COFFEE_REAL_DATA_ENABLED ?? 'true').trim() !== 'false';
  const adminUser = (env.COFFEE_ADMIN_USER || '').trim();
  const adminPassword = String(env.COFFEE_ADMIN_PASSWORD || '');
  if (realDataEnabled && (!adminUser || adminPassword.length < 8)) {
    throw new Error('启用真实数据必须配置 COFFEE_ADMIN_USER 及至少 8 位的 COFFEE_ADMIN_PASSWORD');
  }

  // 额外授权账号：逗号分隔的 账号:密码 对，同样由服务端环境变量管理
  const extraAccounts = String(env.COFFEE_EXTRA_ACCOUNTS || '')
    .split(',').map(x => x.trim()).filter(Boolean)
    .map(pair => {
      const i = pair.indexOf(':');
      if (i <= 0) throw new Error('COFFEE_EXTRA_ACCOUNTS 格式应为 账号:密码,账号:密码');
      const username = pair.slice(0, i).trim();
      const password = pair.slice(i + 1);
      if (!username) throw new Error('COFFEE_EXTRA_ACCOUNTS 中存在空账号');
      if (password.length < 8) throw new Error(`COFFEE_EXTRA_ACCOUNTS 中 ${username} 的密码长度至少 8 位`);
      return { username, password };
    });

  return {
    port,
    host,
    ocr: {
      enabled: Boolean(apiKey && secretKey),
      apiKey,
      secretKey,
      tokenUrl: `${baseUrl}/oauth/2.0/token`,
      recognizeUrl: `${baseUrl}/rest/2.0/ocr/v1/${endpoint}`,
      model: endpoint,
      tokenTtlMs: 25 * 24 * 60 * 60 * 1000,
      timeoutMs: intEnv(env, 'BAIDU_OCR_TIMEOUT_MS', 20000, 1000, 120000),
      maxImageBytes: intEnv(env, 'OCR_MAX_IMAGE_BYTES', 4 * 1024 * 1024, 1024, 10 * 1024 * 1024),
      maxBodyBytes: intEnv(env, 'OCR_MAX_BODY_BYTES', 12 * 1024 * 1024, 1024, 40 * 1024 * 1024),
      maxImages: intEnv(env, 'OCR_MAX_IMAGES', 5, 1, 10),
      rateLimitPerMin: intEnv(env, 'OCR_RATE_LIMIT_PER_MIN', 30, 1, 600),
    },
    speech: {
      enabled: Boolean(speechKey && speechSecret),
      apiKey: speechKey,
      secretKey: speechSecret,
      // 1537=普通话（带标点） 1536=普通话（纯中文） 1737=英语 1637=粤语
      devPid: intEnv(env, 'BAIDU_SPEECH_DEV_PID', 1537, 1, 99999),
      tokenUrl: 'https://openapi.baidu.com/oauth/2.0/token',
      recognizeUrl: (env.BAIDU_SPEECH_URL || 'https://vop.baidu.com/server_api').trim(),
      timeoutMs: intEnv(env, 'BAIDU_SPEECH_TIMEOUT_MS', 20000, 1000, 120000),
      rateLimitPerMin: intEnv(env, 'BAIDU_SPEECH_RATE_LIMIT_PER_MIN', 30, 1, 600),
      maxAudioSeconds: intEnv(env, 'BAIDU_SPEECH_MAX_SECONDS', 30, 1, 60),
      // 本地离线语音识别（sherpa-onnx + SenseVoice）：未配置百度语音密钥时自动启用，无需任何云端 Key
      localEnabled: String(env.SPEECH_LOCAL_ENABLED ?? 'true').trim() !== 'false',
      localDir: path.resolve(rootDir, env.SPEECH_LOCAL_DIR || 'private/asr/sense-voice'),
      localThreads: intEnv(env, 'SPEECH_LOCAL_THREADS', 2, 1, 8),
    },
    corsOrigins,
    rootDir,
    publicDir: require('node:path').join(rootDir, 'public'),
    realData: {
      enabled: realDataEnabled,
      dbPath: require('node:path').resolve(rootDir, env.COFFEE_DATA_DB || 'private/coffee.db'),
      maxBodyBytes: intEnv(env, 'DATA_MAX_BODY_BYTES', 20 * 1024 * 1024, 64 * 1024, 64 * 1024 * 1024),
    },
    auth: {
      username: adminUser,
      password: adminPassword,
      extraAccounts,
      sessionTtlMs: intEnv(env, 'AUTH_SESSION_TTL_MS', 24 * 60 * 60 * 1000, 60 * 1000, 7 * 24 * 60 * 60 * 1000),
      cookieSecure: String(env.COOKIE_SECURE || 'false').trim() === 'true',
      loginRateLimitPerMin: intEnv(env, 'AUTH_RATE_LIMIT_PER_MIN', 12, 1, 120),
    },
  };
}

module.exports = { loadConfig };
