'use strict';

const { Errors } = require('./errors');
const { sendJson } = require('./middleware');

function normalizeBase64(input) {
  if (typeof input !== 'string') return null;
  const match = input.match(/^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/s);
  const raw = (match ? match[1] : input).replace(/\s+/g, '');
  if (!raw || raw.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) return null;
  return raw;
}

function createOcrController(cfg, service) {
  function getConfig(req, res) {
    sendJson(res, 200, {
      ok: true,
      enabled: service.enabled,
      engine: service.enabled ? 'baidu' : 'local',
      model: service.model,
      maxImageBytes: cfg.ocr.maxImageBytes,
      maxImages: cfg.ocr.maxImages,
    });
  }

  async function recognize(req, res, next) {
    try {
      if (!service.enabled) throw Errors.notConfigured();
      const images = req.body?.images;
      if (!Array.isArray(images) || !images.length || images.length > cfg.ocr.maxImages) {
        throw Errors.badRequest(`请提交 1~${cfg.ocr.maxImages} 张图片`);
      }
      const normalized = [];
      for (let i = 0; i < images.length; i++) {
        const base64 = normalizeBase64(images[i]?.base64);
        if (!base64) throw Errors.badRequest(`第 ${i + 1} 张图片编码无效`);
        const bytes = Buffer.from(base64, 'base64').length;
        if (bytes < 1024) throw Errors.badRequest(`第 ${i + 1} 张图片内容过小或已损坏`);
        if (bytes > cfg.ocr.maxImageBytes) {
          throw Errors.payloadTooLarge(`第 ${i + 1} 张图片超过 ${Math.round(cfg.ocr.maxImageBytes / 1024 / 1024)}MB 限制`);
        }
        normalized.push({ base64 });
      }
      const result = await service.recognizeImages(normalized);
      sendJson(res, 200, { ok: true, ...result, count: result.lines.length });
    } catch (err) {
      next(err);
    }
  }

  return { getConfig, recognize };
}

module.exports = { createOcrController };
