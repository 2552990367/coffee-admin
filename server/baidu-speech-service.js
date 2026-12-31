'use strict';

const { Errors } = require('./errors');
const { log } = require('./logger');

// 百度短语音识别错误码映射
const BAIDU_SPEECH_ERRORS = {
  3300: '语音识别参数有误',
  3301: '音频质量太差，请靠近麦克风、在安静环境重试',
  3302: '语音识别鉴权失败，请检查服务端语音识别密钥是否已开通短语音识别权限',
  3303: '语音识别服务暂时异常，请稍后重试',
  3304: '没有识别到语音，请再说一次',
  3305: '说话声音太小，请靠近麦克风再试一次',
  3306: '语音识别免费额度已用尽',
  3307: '音频过长，请分成多次短句录入',
  3308: '音频数据有误，请重新录音',
  3309: '音频超过时长限制，请缩短后重试',
  3310: '音频格式不支持',
};

const TOKEN_ERR_HINT = new Set([110, 111]);

function createBaiduSpeechService(cfg) {
  let tokenCache = null;
  let tokenInflight = null;

  async function postToken(body) {
    let res;
    try {
      res = await fetch(cfg.tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
    } catch (err) {
      log('warn', 'baidu_speech_network_error', { reason: err?.name || 'unknown' });
      throw Errors.upstream('语音识别服务连接失败，请稍后重试', 'UPSTREAM_UNREACHABLE');
    }
    try { return await res.json(); } catch { return {}; }
  }

  async function fetchToken(force = false) {
    if (!force && tokenCache && tokenCache.expiresAt > Date.now() + 5 * 60 * 1000) return tokenCache.accessToken;
    if (tokenInflight) return tokenInflight;
    tokenInflight = (async () => {
      const body = new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: cfg.apiKey,
        client_secret: cfg.secretKey,
      }).toString();
      const payload = await postToken(body);
      if (!payload?.access_token) {
        log('error', 'baidu_speech_token_failed', { error: payload?.error || 'unknown' });
        throw Errors.upstream('语音识别授权失败，请检查服务端语音识别密钥', 'SPEECH_AUTH_FAILED');
      }
      tokenCache = {
        accessToken: payload.access_token,
        expiresAt: Date.now() + (Number(payload.expires_in) * 1000 || 25 * 24 * 60 * 60 * 1000),
      };
      log('info', 'baidu_speech_token_refreshed', { expiresIn: payload.expires_in || null });
      return tokenCache.accessToken;
    })().finally(() => { tokenInflight = null; });
    return tokenInflight;
  }

  async function callVop(pcmBuffer, rate, token) {
    let res;
    try {
      res = await fetch(`${cfg.recognizeUrl}?dev_pid=${encodeURIComponent(cfg.devPid)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          format: 'pcm',
          rate,
          channel: 1,
          cuid: 'coffee-admin-web',
          token,
          dev_pid: cfg.devPid,
          len: pcmBuffer.length,
          speech: pcmBuffer.toString('base64'),
        }),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
    } catch (err) {
      log('warn', 'baidu_speech_network_error', { reason: err?.name || 'unknown' });
      throw Errors.upstream('语音识别服务连接失败，请稍后重试', 'UPSTREAM_UNREACHABLE');
    }
    try { return await res.json(); } catch { return {}; }
  }

  /**
   * 识别一段 PCM 音频（16bit 单声道，16k 或 8k 采样率），返回识别文本。
   * @param {Buffer} pcmBuffer PCM 原始数据
   * @param {number} sampleRate 采样率
   */
  async function recognize(pcmBuffer, sampleRate = 16000, retryOnTokenError = true) {
    if (!cfg.enabled) throw Errors.notConfigured('语音识别服务尚未开通，请先配置百度语音识别密钥', 'SPEECH_NOT_CONFIGURED');
    const rate = Number(sampleRate) === 8000 ? 8000 : 16000;
    const token = await fetchToken();
    const payload = await callVop(pcmBuffer, rate, token);
    const errNo = Number(payload?.err_no || 0);
    if (errNo) {
      if (TOKEN_ERR_HINT.has(errNo) && retryOnTokenError) {
        tokenCache = null;
        return recognize(pcmBuffer, rate, false);
      }
      const message = BAIDU_SPEECH_ERRORS[errNo] || `语音识别失败（${payload?.err_msg || errNo}）`;
      log('warn', 'baidu_speech_error', { errNo, errMsg: payload?.err_msg || '' });
      throw Errors.upstream(message, `SPEECH_ERR_${errNo}`);
    }
    return Array.isArray(payload?.result) ? payload.result.join('').trim() : '';
  }

  return { enabled: cfg.enabled, engine: cfg.enabled ? 'baidu' : 'none', recognize, fetchToken };
}

module.exports = { createBaiduSpeechService };
