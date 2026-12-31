const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  }
});

const clean = (value, max = 255) => typeof value === 'string' ? value.trim().slice(0, max) : '';

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env.VISITOR_DB) return json({ ok: false, error: 'database unavailable' }, 503);

  let input;
  try {
    input = await request.json();
  } catch {
    return json({ ok: false, error: 'invalid json' }, 400);
  }

  const event = clean(input.event, 20);
  const visitorId = clean(input.visitorId, 80);
  const sessionId = clean(input.sessionId, 80);
  const pageViewId = clean(input.pageViewId, 80);
  const pagePath = clean(input.path, 500);
  const referrer = clean(input.referrer, 500);
  if (!['start', 'heartbeat', 'end'].includes(event) || !visitorId || !sessionId || !pageViewId || !pagePath) {
    return json({ ok: false, error: 'invalid payload' }, 400);
  }

  const now = new Date();
  const requestedStart = new Date(input.startedAt);
  const startedAt = Number.isFinite(requestedStart.getTime()) && requestedStart <= now
    ? requestedStart
    : now;
  const duration = Math.max(0, Math.min(86400, Math.floor((now - startedAt) / 1000)));
  const requestedPageStart = new Date(input.pageEnteredAt);
  const pageEnteredAt = Number.isFinite(requestedPageStart.getTime()) && requestedPageStart <= now
    ? requestedPageStart
    : now;
  const reportedPageDuration = Number(input.pageDurationSeconds);
  const pageDuration = Number.isFinite(reportedPageDuration)
    ? Math.max(0, Math.min(86400, Math.floor(reportedPageDuration)))
    : Math.max(0, Math.min(86400, Math.floor((now - pageEnteredAt) / 1000)));
  const ip = clean(request.headers.get('CF-Connecting-IP'), 64);
  const cf = request.cf || {};
  const country = clean(cf.country, 80);
  const region = clean(cf.region, 120);
  const city = clean(cf.city, 120);
  const userAgent = clean(request.headers.get('user-agent'), 500);

  if (event === 'start') {
    const existing = await env.VISITOR_DB.prepare(
      'SELECT visit_number FROM coffee_visitor_sessions WHERE session_id = ?'
    ).bind(sessionId).first();
    if (!existing) {
      const count = await env.VISITOR_DB.prepare(
        'SELECT COUNT(*) AS total FROM coffee_visitor_sessions WHERE visitor_id = ?'
      ).bind(visitorId).first();
      const visitNumber = Number(count?.total || 0) + 1;
      await env.VISITOR_DB.prepare(`
        INSERT INTO coffee_visitor_sessions
          (visitor_id, session_id, ip_address, country, region, city, started_at,
           last_seen_at, duration_seconds, visit_number, page_path, user_agent, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
      `).bind(
        visitorId, sessionId, ip, country, region, city, startedAt.toISOString(),
        now.toISOString(), visitNumber, pagePath, userAgent, now.toISOString()
      ).run();
    }

    await env.VISITOR_DB.prepare(`
      INSERT OR IGNORE INTO coffee_visitor_page_views
        (page_view_id, visitor_id, session_id, ip_address, country, region, city,
         page_path, referrer, entered_at, last_seen_at, duration_seconds, user_agent, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).bind(
      pageViewId, visitorId, sessionId, ip, country, region, city,
      pagePath, referrer, pageEnteredAt.toISOString(), now.toISOString(), userAgent, now.toISOString()
    ).run();
  }

  await env.VISITOR_DB.prepare(`
    UPDATE coffee_visitor_sessions
    SET last_seen_at = ?, duration_seconds = MAX(duration_seconds, ?),
        page_path = ?, updated_at = ?
    WHERE session_id = ? AND visitor_id = ?
  `).bind(now.toISOString(), duration, pagePath, now.toISOString(), sessionId, visitorId).run();

  await env.VISITOR_DB.prepare(`
    UPDATE coffee_visitor_page_views
    SET last_seen_at = ?, duration_seconds = MAX(duration_seconds, ?),
        exited_at = CASE WHEN ? = 'end' THEN ? ELSE exited_at END,
        updated_at = ?
    WHERE page_view_id = ? AND session_id = ? AND visitor_id = ?
  `).bind(
    now.toISOString(), pageDuration, event, now.toISOString(), now.toISOString(),
    pageViewId, sessionId, visitorId
  ).run();
  return json({ ok: true });
}

export function onRequestGet() {
  return json({ ok: false, error: 'method not allowed' }, 405);
}
