'use strict';

const { sendJson } = require('./middleware');
const { Errors } = require('./errors');

function createSpeechController(cfg, service) {
  const getConfig = (req, res) => sendJson(res, 200, {
    enabled: Boolean(service.enabled),
    engine: service.enabled ? (service.engine || 'baidu') : 'none',
    maxSeconds: cfg.speech.maxAudioSeconds,
  });

  const recognize = async (req, res, body) => {
    if (!service.enabled) {
      throw Errors.notConfigured('语音识别服务尚未开通，请先在服务器配置语音识别模型或密钥', 'SPEECH_NOT_CONFIGURED');
    }
    const audio = typeof body?.audio === 'string' ? body.audio : '';
    if (!audio) throw Errors.badRequest('缺少音频数据');
    const pcm = Buffer.from(audio, 'base64');
    const maxBytes = cfg.speech.maxAudioSeconds * 16000 * 2 + 4096;
    if (!pcm.length || pcm.length > maxBytes) {
      throw Errors.badRequest(`音频为空或超过 ${cfg.speech.maxAudioSeconds} 秒限制`);
    }
    const sampleRate = Number(body?.sampleRate) === 8000 ? 8000 : 16000;
    const text = await service.recognize(pcm, sampleRate);
    if (!text) throw Errors.badRequest('没有识别到语音，请再说一次');
    sendJson(res, 200, { ok: true, text });
  };

  return { getConfig, recognize };
}

module.exports = { createSpeechController };
