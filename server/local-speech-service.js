'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Errors } = require('./errors');
const { log } = require('./logger');

/**
 * 本地离线语音识别（sherpa-onnx + SenseVoice 小模型）
 * - 无需云端密钥，音频不出服务器；模型放在 private/asr/sense-voice/（不随代码提交）
 * - 模型或依赖缺失时自动禁用（enabled=false），不影响其它功能
 */
function createLocalSpeechService(cfg) {
  const modelDir = path.resolve(cfg.localDir || 'private/asr/sense-voice');
  const modelFile = path.join(modelDir, 'model.int8.onnx');
  const tokensFile = path.join(modelDir, 'tokens.txt');
  let hasModule = false;
  try { require.resolve('sherpa-onnx-node'); hasModule = true; } catch { hasModule = false; }
  const enabled = Boolean(cfg.localEnabled !== false) && hasModule
    && fs.existsSync(modelFile) && fs.existsSync(tokensFile);

  let recognizer = null;
  let initFailed = false;

  function ensureRecognizer() {
    if (recognizer) return recognizer;
    if (!enabled) throw Errors.notConfigured('本地语音识别模型尚未安装', 'SPEECH_NOT_CONFIGURED');
    if (initFailed) throw Errors.upstream('本地语音识别引擎初始化失败，请稍后重试或联系管理员', 'SPEECH_LOCAL_INIT_FAILED');
    try {
      // eslint-disable-next-line global-require
      const sherpa = require('sherpa-onnx-node');
      const t0 = Date.now();
      recognizer = new sherpa.OfflineRecognizer({
        featConfig: { sampleRate: 16000, featureDim: 80 },
        modelConfig: {
          senseVoice: {
            model: modelFile,
            language: 'zh',
            useInverseTextNormalization: 1,
          },
          tokens: tokensFile,
          numThreads: Math.max(1, Math.min(Number(cfg.localThreads) || 2, os.cpus().length || 1)),
          provider: 'cpu',
          debug: 0,
        },
      });
      log('info', 'local_speech_ready', { model: path.basename(modelFile), loadMs: Date.now() - t0 });
      return recognizer;
    } catch (err) {
      initFailed = true;
      log('error', 'local_speech_init_failed', { message: String((err && err.message) || err).slice(0, 300) });
      throw Errors.upstream('本地语音识别引擎初始化失败，请稍后重试或联系管理员', 'SPEECH_LOCAL_INIT_FAILED');
    }
  }

  /**
   * 识别一段 PCM 音频（16bit 单声道，16k/8k 采样率）
   * @param {Buffer} pcmBuffer PCM 原始数据
   * @param {number} sampleRate 采样率
   */
  async function recognize(pcmBuffer, sampleRate = 16000) {
    const rec = ensureRecognizer();
    const rate = Number(sampleRate) === 8000 ? 8000 : 16000;
    const count = Math.floor(pcmBuffer.length / 2);
    const samples = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      samples[i] = pcmBuffer.readInt16LE(i * 2) / 32768;
    }
    try {
      const t0 = Date.now();
      const stream = rec.createStream();
      stream.acceptWaveform({ sampleRate: rate, samples });
      rec.decode(stream);
      const result = rec.getResult(stream) || {};
      const text = String(result.text || '').trim();
      log('info', 'local_speech_recognized', { ms: Date.now() - t0, audioSec: Number((count / rate).toFixed(2)), chars: text.length });
      return text;
    } catch (err) {
      log('error', 'local_speech_decode_failed', { message: String((err && err.message) || err).slice(0, 300) });
      throw Errors.upstream('语音识别失败，请再说一次', 'SPEECH_LOCAL_DECODE_FAILED');
    }
  }

  return { enabled, engine: enabled ? 'local' : 'none', recognize };
}

module.exports = { createLocalSpeechService };
