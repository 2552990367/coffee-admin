'use strict';

class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    if (details) this.details = details;
  }
}

const Errors = {
  badRequest: (message, code = 'BAD_REQUEST') => new AppError(400, code, message),
  unauthorized: (message = '请先登录以访问真实业务数据') => new AppError(401, 'UNAUTHORIZED', message),
  forbidden: (message = '无权访问该资源') => new AppError(403, 'FORBIDDEN', message),
  notFound: (message = '资源不存在') => new AppError(404, 'NOT_FOUND', message),
  payloadTooLarge: (message = '图片过大，请压缩后重试') => new AppError(413, 'PAYLOAD_TOO_LARGE', message),
  tooManyRequests: () => new AppError(429, 'RATE_LIMITED', '识别请求过于频繁，请稍后重试'),
  notConfigured: (message = '云端识别尚未配置密钥', code = 'OCR_NOT_CONFIGURED') => new AppError(503, code, message),
  upstream: (message, code = 'UPSTREAM_ERROR') => new AppError(502, code, message),
  internal: () => new AppError(500, 'INTERNAL_ERROR', '服务暂时不可用，请稍后重试'),
};

module.exports = { AppError, Errors };
