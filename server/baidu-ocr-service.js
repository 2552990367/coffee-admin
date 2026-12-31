'use strict';

const { Errors } = require('./errors');
const { log } = require('./logger');

const BAIDU_ERROR_MESSAGES = {
  17: '云端识别请求过多，请稍后重试',
  18: '云端识别并发已满，请稍后重试',
  19: '云端识别免费额度已用尽或套餐已到期',
  110: '云端访问令牌已过期',
  111: '云端访问令牌无效',
  216630: '云端请求参数有误',
  282310: '图片格式不支持，请更换 JPG/PNG/BMP 图片',
  282311: '图片尺寸或大小超出限制',
  282312: '图片内容无法识别，请更换清晰图片',
};

function mapBaiduError(payload) {
  const code = Number(payload?.error_code || 0);
  const raw = String(payload?.error_msg || '');
  const message = BAIDU_ERROR_MESSAGES[code] || (raw ? `云端识别失败：${raw}` : '云端识别失败，请稍后重试');
  const kind = code === 19 ? 'OCR_QUOTA_EXCEEDED' : code === 110 || code === 111 ? 'OCR_TOKEN_INVALID' : 'UPSTREAM_ERROR';
  return Errors.upstream(message, kind);
}

async function postForm(url, body, timeoutMs) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    log('warn', 'baidu_ocr_network_error', { reason: err?.name || 'unknown' });
    throw Errors.upstream('云端识别服务连接失败，请稍后重试', 'UPSTREAM_UNREACHABLE');
  }
  let payload;
  try {
    payload = await res.json();
  } catch {
    throw Errors.upstream('云端识别服务返回异常，请稍后重试', 'UPSTREAM_BAD_RESPONSE');
  }
  return payload;
}

function createBaiduOcrService(cfg) {
  let tokenCache = null;
  let tokenInflight = null;

  async function fetchToken(force = false) {
    if (!force && tokenCache && tokenCache.expiresAt > Date.now() + 5 * 60 * 1000) {
      return tokenCache.accessToken;
    }
    if (tokenInflight) return tokenInflight;
    tokenInflight = (async () => {
      const body = new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: cfg.apiKey,
        client_secret: cfg.secretKey,
      }).toString();
      const payload = await postForm(cfg.tokenUrl, body, cfg.timeoutMs);
      if (!payload?.access_token) {
        log('error', 'baidu_ocr_token_failed', { errorCode: payload?.error_code || 0 });
        throw Errors.upstream('云端识别授权失败，请检查服务端密钥配置', 'OCR_AUTH_FAILED');
      }
      tokenCache = {
        accessToken: payload.access_token,
        expiresAt: Date.now() + (Number(payload.expires_in) * 1000 || cfg.tokenTtlMs),
      };
      log('info', 'baidu_ocr_token_refreshed', { expiresIn: payload.expires_in || null });
      return tokenCache.accessToken;
    })().finally(() => { tokenInflight = null; });
    return tokenInflight;
  }

  function orderLines(wordsResult) {
    const items = (wordsResult || [])
      .map(x => ({
        words: String(x?.words || '').trim(),
        top: Number(x?.location?.top ?? Number.MAX_SAFE_INTEGER),
        left: Number(x?.location?.left ?? 0),
      }))
      .filter(x => x.words);
    const hasLocation = (wordsResult || []).some(x => x?.location && Number.isFinite(Number(x.location.top)));
    if (!hasLocation) return items.map(x => x.words);
    items.sort((a, b) => a.top - b.top || a.left - b.left);
    const rows = [];
    for (const item of items) {
      const last = rows[rows.length - 1];
      if (last && Math.abs(last.top - item.top) <= 10) {
        last.parts.push(item);
        last.top = Math.min(last.top, item.top);
      } else {
        rows.push({ top: item.top, parts: [item] });
      }
    }
    return rows.map(row => row.parts.sort((a, b) => a.left - b.left).map(x => x.words).join(' '));
  }

  async function recognizeOne(base64, retryOnTokenError = true) {
    if (!cfg.enabled) throw Errors.notConfigured();
    const token = await fetchToken();
    const body = new URLSearchParams({ image: base64, detect_direction: 'true', probability: 'true' }).toString();
    const payload = await postForm(`${cfg.recognizeUrl}?access_token=${encodeURIComponent(token)}`, body, cfg.timeoutMs);
    if (payload?.error_code) {
      const code = Number(payload.error_code);
      if ((code === 110 || code === 111) && retryOnTokenError) {
        tokenCache = null;
        return recognizeOne(base64, false);
      }
      throw mapBaiduError(payload);
    }
    return orderLines(payload?.words_result);
  }

  async function recognizeImages(images) {
    const allLines = [];
    const pages = [];
    for (let i = 0; i < images.length; i++) {
      const lines = await recognizeOne(images[i].base64);
      allLines.push(...lines);
      pages.push({ index: i + 1, lines, text: lines.join('\n') });
      log('info', 'baidu_ocr_image_done', { index: i + 1, lines: lines.length });
    }
    const text = pages.map(p => `===== 图片 ${p.index} =====\n${p.text}`).join('\n');
    return { engine: 'baidu', model: cfg.model, lines: allLines, pages, text };
  }

  return { enabled: cfg.enabled, model: cfg.model, recognizeImages, fetchToken };
}

module.exports = { createBaiduOcrService };
