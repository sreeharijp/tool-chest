/**
 * Tool Chest — Cloudflare Workers Edge JSON API
 *
 * Implements stateless POST /v1/* endpoints matching openapi.json:
 *   GET  /v1/health
 *   POST /v1/solar-shadow
 *   POST /v1/timeseries/analyze
 *   POST /webhooks/billing   (skeleton verification hook for Razorpay / MoR)
 *
 * Security:
 *   - CORS is checked against env.ALLOWED_ORIGINS (avoid wildcard in production).
 *   - Metered routes require Authorization: Bearer <key>.
 *   - Store secrets with `wrangler secret put API_KEYS`, never in static frontend code.
 */

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

function getCorsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowList = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Expose-Headers':
      'X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-Credits-Used, X-Request-Id',
    Vary: 'Origin',
  };

  if (origin && allowList.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(body, status, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Bearer API key validation.
 * In production, replace the env.API_KEYS check with:
 *   1. Cloudflare KV lookup: const plan = await env.API_KEYS_KV.get(`key:${hashedKey}`, 'json');
 *   2. Or D1 query checking status='active' and remaining credits > 0.
 *   3. Write metering record asynchronously via ctx.waitUntil(env.USAGE_DB.prepare(...).run()).
 */
async function authenticateRequest(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return { ok: false, status: 401, error: 'Missing Authorization: Bearer <api_key> header.' };
  }
  const token = match[1].trim();
  const validKeys = String(env.API_KEYS || '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);

  if (validKeys.length === 0) {
    return {
      ok: false,
      status: 503,
      error: 'Worker API_KEYS secret is not configured. Run `wrangler secret put API_KEYS` or bind KV/D1.',
    };
  }

  let found = false;
  for (const key of validKeys) {
    if (timingSafeEqual(token, key)) found = true;
  }
  if (!found) {
    return { ok: false, status: 401, error: 'Invalid API key.' };
  }

  const limit = Number(env.RATE_LIMIT_PER_MIN || 60);
  return {
    ok: true,
    keyId: token.slice(0, 8),
    rateLimit: {
      limit,
      remaining: Math.max(0, limit - 1),
      resetEpoch: Math.floor(Date.now() / 1000) + 60,
    },
  };
}

// ---------------------------------------------------------------------------
// 1. Solar Altitude & Shadow-Length Calculator
// ---------------------------------------------------------------------------
function handleSolarShadow(body) {
  const lat = Number(body.latitudeDeg);
  const doy = Number(body.dayOfYear);
  const hour = Number(body.solarHour);
  const height = Number(body.obstacleHeightM);
  if (![lat, doy, hour, height].every(Number.isFinite)) {
    throw new Error('latitudeDeg, dayOfYear, solarHour, and obstacleHeightM must all be finite numbers.');
  }
  const latC = Math.max(-89.9, Math.min(89.9, lat));
  const doyC = Math.max(1, Math.min(365, Math.round(doy)));
  const declDeg = 23.45 * Math.sin(((360 / 365) * (284 + doyC)) * DEG);
  const haDeg = (hour - 12) * 15;
  const latR = latC * DEG;
  const declR = declDeg * DEG;
  const haR = haDeg * DEG;
  const sinAlt = Math.max(-1, Math.min(1, Math.sin(latR) * Math.sin(declR) + Math.cos(latR) * Math.cos(declR) * Math.cos(haR)));
  const altR = Math.asin(sinAlt);
  const altDeg = altR * RAD;
  const cosAz = Math.max(-1, Math.min(1, (Math.sin(declR) - Math.sin(latR) * sinAlt) / (Math.cos(latR) * Math.max(1e-9, Math.cos(altR)))));
  let azDeg = Math.acos(cosAz) * RAD;
  if (haDeg > 0) azDeg = 360 - azDeg;
  const isDaylight = altDeg > 0;
  const cosH0 = -Math.tan(latR) * Math.tan(declR);
  let sunriseHour = null;
  let sunsetHour = null;
  let daylightHours = 0;
  if (cosH0 <= -1) daylightHours = 24;
  else if (cosH0 < 1) {
    const h0 = Math.acos(cosH0) * RAD;
    daylightHours = (2 * h0) / 15;
    sunriseHour = Number((12 - h0 / 15).toFixed(3));
    sunsetHour = Number((12 + h0 / 15).toFixed(3));
  }
  return {
    latitudeDeg: latC,
    dayOfYear: doyC,
    solarHour: hour,
    obstacleHeightM: Math.max(0, height),
    declinationDeg: Number(declDeg.toFixed(3)),
    hourAngleDeg: Number(haDeg.toFixed(3)),
    altitudeDeg: Number(altDeg.toFixed(3)),
    azimuthDeg: Number(azDeg.toFixed(3)),
    shadowBearingDeg: Number(((azDeg + 180) % 360).toFixed(3)),
    isDaylight,
    shadowLengthM: isDaylight ? Number((Math.max(0, height) / Math.tan(altR)).toFixed(4)) : null,
    sunriseHour,
    sunsetHour,
    daylightHours: Number(daylightHours.toFixed(3)),
  };
}

// ---------------------------------------------------------------------------
// 2. Time-Series Summary Analysis & SMA (CSV Studio)
// ---------------------------------------------------------------------------
function handleTimeseriesAnalyze(body) {
  if (!body || typeof body.series !== 'object' || body.series === null) {
    throw new Error('Request body must include a "series" object mapping column names to numeric arrays.');
  }
  const smaWin = Math.max(0, Math.min(500, Math.floor(Number(body.movingAverageWindow || 0))));
  const stats = {};
  const movingAverages = {};

  for (const [name, rawArr] of Object.entries(body.series)) {
    if (!Array.isArray(rawArr)) continue;
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    let sumSq = 0;
    let count = 0;
    let first = null;
    let last = null;
    let minIdx = -1;
    let maxIdx = -1;

    for (let i = 0; i < rawArr.length; i++) {
      const v = rawArr[i];
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      if (count === 0) first = v;
      last = v;
      if (v < min) { min = v; minIdx = i; }
      if (v > max) { max = v; maxIdx = i; }
      sum += v;
      sumSq += v * v;
      count++;
    }

    if (count > 0) {
      const mean = sum / count;
      const variance = Math.max(0, sumSq / count - mean * mean);
      stats[name] = {
        count,
        min,
        minIndex: minIdx,
        max,
        maxIndex: maxIdx,
        mean: Number(mean.toFixed(6)),
        std: Number(Math.sqrt(variance).toFixed(6)),
        first,
        last,
        delta: Number((last - first).toFixed(6)),
      };
    } else {
      stats[name] = { count: 0 };
    }

    if (smaWin > 1) {
      const sma = [];
      for (let i = 0; i < rawArr.length; i++) {
        let s = 0;
        let c = 0;
        for (let j = Math.max(0, i - smaWin + 1); j <= i; j++) {
          const v = rawArr[j];
          if (typeof v === 'number' && Number.isFinite(v)) {
            s += v;
            c++;
          }
        }
        sma.push(c > 0 ? Number((s / c).toFixed(6)) : null);
      }
      movingAverages[name] = sma;
    }
  }

  return {
    seriesCount: Object.keys(stats).length,
    sampleCount: Array.isArray(body.timestamps) ? body.timestamps.length : null,
    stats,
    ...(smaWin > 1 ? { movingAverageWindow: smaWin, movingAverages } : {}),
  };
}

// ---------------------------------------------------------------------------
// 3. Anti-Spam Feedback Relay -> Tool Chest Gmail (via Resend or Webhook)
// ---------------------------------------------------------------------------
const FEEDBACK_CATEGORIES = new Set(['general', 'csv-studio', 'solar-shadow', 'bug', 'feature']);
const FEEDBACK_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const FEEDBACK_URL_RE = /(https?:\/\/|www\.)\S+/gi;
const FEEDBACK_RATE_MAP = new Map(); // Per-isolate burst limiter (use KV/Durable Object for global limits)

function stripCRLF(str) {
  return String(str || '').replace(/[\r\n]+/g, ' ').trim();
}

function checkFeedbackRateLimit(ip, maxHits = 3, windowMs = 600_000) {
  const now = Date.now();
  const key = ip || 'unknown';
  const hits = (FEEDBACK_RATE_MAP.get(key) || []).filter((ts) => now - ts < windowMs);
  if (hits.length >= maxHits) {
    return false;
  }
  hits.push(now);
  FEEDBACK_RATE_MAP.set(key, hits);
  // Keep map bounded in memory
  if (FEEDBACK_RATE_MAP.size > 2000) {
    const oldestKey = FEEDBACK_RATE_MAP.keys().next().value;
    FEEDBACK_RATE_MAP.delete(oldestKey);
  }
  return true;
}

async function verifyTurnstile(token, ip, secretKey) {
  if (!secretKey) return { ok: true, skipped: true };
  if (!token) return { ok: false, error: 'Please complete the anti-spam verification.' };
  const form = new URLSearchParams();
  form.set('secret', secretKey);
  form.set('response', token);
  if (ip) form.set('remoteip', ip);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: form,
  });
  const data = await res.json().catch(() => ({ success: false }));
  return data.success ? { ok: true } : { ok: false, error: 'Anti-spam verification failed. Please retry.' };
}

async function handleFeedbackSubmission(request, body, env) {
  // 1) Honeypot: silently succeed so bots never know they were filtered
  if (body && typeof body.company === 'string' && body.company.trim() !== '') {
    return { status: 200, payload: { ok: true, message: 'Feedback received.' } };
  }

  // 2) Require ALLOWED_ORIGINS match for browser submissions
  const origin = request.headers.get('Origin') || '';
  const allowList = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (origin && allowList.length > 0 && !allowList.includes(origin)) {
    return { status: 403, payload: { ok: false, error: 'Origin not permitted.' } };
  }

  // 3) Per-IP burst limit (3 per 10 minutes per isolate)
  const ip = request.headers.get('CF-Connecting-IP') || '';
  if (!checkFeedbackRateLimit(ip)) {
    return { status: 429, payload: { ok: false, error: 'Too many submissions. Please try again later.' } };
  }

  // 4) Minimum fill-time check (blocks instant scripted POSTs)
  const elapsedMs = Number(body?.elapsedMs ?? 0);
  if (!Number.isFinite(elapsedMs) || elapsedMs < 3000) {
    return { status: 400, payload: { ok: false, error: 'Submission was too fast. Please try again.' } };
  }

  // 5) Input validation & spam-link cap
  const category = FEEDBACK_CATEGORIES.has(body?.category) ? body.category : 'general';
  const message = String(body?.message || '').trim();
  const replyEmail = body?.replyEmail ? stripCRLF(body.replyEmail) : null;
  const pageUrl = stripCRLF(body?.pageUrl || '').slice(0, 200);

  if (message.length < 10 || message.length > 2000) {
    return { status: 400, payload: { ok: false, error: 'Message must be between 10 and 2,000 characters.' } };
  }
  if (replyEmail && !FEEDBACK_EMAIL_RE.test(replyEmail)) {
    return { status: 400, payload: { ok: false, error: 'Invalid reply email address.' } };
  }
  if ((message.match(FEEDBACK_URL_RE) || []).length > 2) {
    return { status: 400, payload: { ok: false, error: 'Too many links in message (max 2 allowed).' } };
  }

  // 6) Optional Cloudflare Turnstile verification (enforced whenever TURNSTILE_SECRET_KEY is set)
  const turnstile = await verifyTurnstile(body?.turnstileToken, ip, env.TURNSTILE_SECRET_KEY);
  if (!turnstile.ok) {
    return { status: 403, payload: { ok: false, error: turnstile.error } };
  }

  const subject = `[Tool Chest Feedback: ${category}]`;
  const textBody = [
    `Category: ${category}`,
    `Reply-To: ${replyEmail || '(none provided)'}`,
    `Page: ${pageUrl || '(unknown)'}`,
    `Time: ${new Date().toISOString()}`,
    '',
    message,
  ].join('\n');

  // 7) Deliver privately to Tool Chest Gmail via Resend API OR a private webhook (e.g., Google Apps Script)
  if (env.RESEND_API_KEY && env.FEEDBACK_TO_EMAIL) {
    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: env.FEEDBACK_FROM_EMAIL || 'Tool Chest <onboarding@resend.dev>',
        to: [env.FEEDBACK_TO_EMAIL],
        subject,
        text: textBody,
        ...(replyEmail ? { reply_to: replyEmail } : {}),
      }),
    });
    if (!resendRes.ok) {
      return { status: 502, payload: { ok: false, error: 'Email relay rejected the message.' } };
    }
    return { status: 200, payload: { ok: true, delivered: true } };
  }

  if (env.FEEDBACK_WEBHOOK_URL) {
    const hookRes = await fetch(env.FEEDBACK_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject, category, replyEmail, message, pageUrl }),
    });
    if (!hookRes.ok) {
      return { status: 502, payload: { ok: false, error: 'Feedback webhook rejected the message.' } };
    }
    return { status: 200, payload: { ok: true, delivered: true } };
  }

  return {
    status: 503,
    payload: {
      ok: false,
      error: 'Feedback delivery not configured. Set FEEDBACK_TO_EMAIL + RESEND_API_KEY (or FEEDBACK_WEBHOOK_URL) via wrangler secret.',
    },
  };
}

// ---------------------------------------------------------------------------
// Main Worker Entry Point
// ---------------------------------------------------------------------------
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = getCorsHeaders(request, env);
    const requestId = crypto.randomUUID();

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    if (request.method === 'GET' && url.pathname === '/v1/health') {
      return jsonResponse(
        {
          ok: true,
          service: 'tool-chest-api',
          version: '1.0.0',
          timestamp: new Date().toISOString(),
        },
        200,
        { ...cors, 'X-Request-Id': requestId }
      );
    }

    if (request.method === 'POST' && url.pathname === '/webhooks/billing') {
      return jsonResponse(
        { ok: false, error: 'Configure WEBHOOK_SECRET HMAC verification and KV/D1 credit updates before enabling.' },
        501,
        { ...cors, 'X-Request-Id': requestId }
      );
    }

    // Public anti-spam feedback relay (no Bearer key required; protected by CORS, honeypot,
    // fill-time check, URL cap, per-IP rate limit, and optional Turnstile secret).
    if (request.method === 'POST' && url.pathname === '/v1/feedback') {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ ok: false, error: 'Invalid JSON request body.' }, 400, {
          ...cors,
          'X-Request-Id': requestId,
        });
      }
      const outcome = await handleFeedbackSubmission(request, body, env);
      return jsonResponse(outcome.payload, outcome.status, {
        ...cors,
        'X-Request-Id': requestId,
      });
    }

    if (request.method === 'POST' && url.pathname.startsWith('/v1/')) {
      const auth = await authenticateRequest(request, env);
      if (!auth.ok) {
        return jsonResponse({ ok: false, error: auth.error }, auth.status, {
          ...cors,
          'X-Request-Id': requestId,
        });
      }

      const meterHeaders = {
        ...cors,
        'X-Request-Id': requestId,
        'X-RateLimit-Limit': String(auth.rateLimit.limit),
        'X-RateLimit-Remaining': String(auth.rateLimit.remaining),
        'X-RateLimit-Reset': String(auth.rateLimit.resetEpoch),
        'X-Credits-Used': '1',
      };

      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ ok: false, error: 'Invalid JSON request body.' }, 400, meterHeaders);
      }

      try {
        let result;
        if (url.pathname === '/v1/solar-shadow') result = handleSolarShadow(body);
        else if (url.pathname === '/v1/timeseries/analyze') result = handleTimeseriesAnalyze(body);
        else return jsonResponse({ ok: false, error: `Unknown endpoint: ${url.pathname}` }, 404, meterHeaders);

        // Production metering hook:
        // ctx.waitUntil(recordUsage(env.USAGE_DB, auth.keyId, url.pathname, 1));
        void ctx;

        return jsonResponse({ ok: true, result }, 200, meterHeaders);
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message || 'Calculation failed.' }, 400, meterHeaders);
      }
    }

    return jsonResponse({ ok: false, error: 'Not found' }, 404, {
      ...cors,
      'X-Request-Id': requestId,
    });
  },
};
