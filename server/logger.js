'use strict';

function log(level, event, fields = {}) {
  const safe = { ...fields };
  for (const key of ['apiKey', 'secretKey', 'accessToken', 'image', 'base64', 'authorization', 'cookie']) {
    if (key in safe) safe[key] = '[REDACTED]';
  }
  const record = { ts: new Date().toISOString(), level, event, ...safe };
  const line = JSON.stringify(record);
  if (level === 'error') process.stderr.write(line + '\n');
  else process.stdout.write(line + '\n');
}

module.exports = { log };
