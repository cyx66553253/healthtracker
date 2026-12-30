// POST /api/weight — records one weight entry.
//
// The browser never talks to the real data API directly: this Vercel function
// forwards the request so the API token stays server-side.
//
// Environment variables (set in Vercel → Project → Settings → Environment Variables):
//   WEIGHT_API_URL    the upstream endpoint that stores the weight
//   WEIGHT_API_TOKEN  (optional) sent as "Authorization: Bearer <token>"
//
// Until WEIGHT_API_URL is set, the function answers in mock mode
// ({ ok: true, mock: true }) so the UI can be tried without the real API.

const MIN_KG = 20;
const MAX_KG = 300;
const UPSTREAM_TIMEOUT_MS = 10_000;

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: '请求格式错误' }, 400);
  }

  const weightKg = Number(body?.weightKg);
  if (!Number.isFinite(weightKg) || weightKg < MIN_KG || weightKg > MAX_KG) {
    return json({ ok: false, error: `体重需在 ${MIN_KG}–${MAX_KG} kg 之间` }, 400);
  }

  const recordedAt = isValidDate(body?.recordedAt) ? body.recordedAt : new Date().toISOString();
  const entry = { weightKg: Math.round(weightKg * 100) / 100, recordedAt };

  const apiUrl = process.env.WEIGHT_API_URL;
  if (!apiUrl) {
    return json({ ok: true, mock: true, ...entry });
  }

  let upstream;
  try {
    upstream = await fetch(apiUrl, buildUpstreamRequest(entry));
  } catch (err) {
    console.error('weight upstream request failed', err);
    const timedOut = err?.name === 'TimeoutError';
    return json({ ok: false, error: timedOut ? '数据接口超时' : '无法连接数据接口' }, 502);
  }

  const upstreamBody = await readBody(upstream);
  if (!upstream.ok) {
    console.error('weight upstream error', upstream.status, upstreamBody);
    return json({ ok: false, error: `数据接口返回 ${upstream.status}` }, 502);
  }

  return json({ ok: true, ...entry, upstream: upstreamBody });
}

// Shapes the request to the real API. Adjust this once the API spec is known.
function buildUpstreamRequest({ weightKg, recordedAt }) {
  const headers = { 'Content-Type': 'application/json' };
  if (process.env.WEIGHT_API_TOKEN) {
    headers.Authorization = `Bearer ${process.env.WEIGHT_API_TOKEN}`;
  }
  return {
    method: 'POST',
    headers,
    body: JSON.stringify({ weight: weightKg, unit: 'kg', recorded_at: recordedAt }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  };
}

async function readBody(response) {
  const text = await response.text().catch(() => '');
  try {
    return JSON.parse(text);
  } catch {
    return text || null;
  }
}

function isValidDate(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
