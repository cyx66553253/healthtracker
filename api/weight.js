// POST /api/weight — records today's weight.
//
// The browser never talks to the data API directly: this Vercel function
// forwards the request so the API token stays server-side.
//
// Upstream: the "Health - Write Weight" workflow on Alpha Intelligence.
// It writes weight_kg into column B of today's row (Singapore date) on the
// first tab of the health Google Sheet, reads it back, and answers
// data.outputs.result === true only when the write is confirmed.
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   WEIGHT_API_TOKEN  required; sent as "Authorization: Bearer <token>"
//   WEIGHT_API_URL    optional override of the workflow run endpoint
//
// Without WEIGHT_API_TOKEN the function answers in mock mode
// ({ ok: true, mock: true }) so the UI can be tried locally.

const DEFAULT_API_URL = 'https://ai.insea.io/api/workflows/31965/run';
const MIN_KG = 20;
const MAX_KG = 300;
const UPSTREAM_TIMEOUT_MS = 25_000;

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

  const token = process.env.WEIGHT_API_TOKEN;
  if (!token) {
    return json({ ok: true, mock: true, ...entry });
  }

  let upstream;
  try {
    upstream = await fetch(process.env.WEIGHT_API_URL || DEFAULT_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ weight_kg: entry.weightKg }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    console.error('weight upstream request failed', err);
    const timedOut = err?.name === 'TimeoutError';
    return json({ ok: false, error: timedOut ? '数据接口超时' : '无法连接数据接口' }, 502);
  }

  const result = await readJson(upstream);
  const requestId = result?.request_id;

  if (upstream.status === 401 || upstream.status === 403) {
    console.error('weight upstream auth failed', upstream.status, requestId, result?.error);
    return json({ ok: false, error: 'API token 无效或没有权限' }, 502);
  }
  if (!upstream.ok) {
    console.error('weight upstream error', upstream.status, requestId, result?.error);
    return json({ ok: false, error: `数据接口返回 ${upstream.status}` }, 502);
  }
  if (result?.data?.status !== 'succeeded') {
    console.error('weight workflow not succeeded', requestId, result?.data?.status, result?.error);
    return json({ ok: false, error: '写入流程没有执行完成' }, 502);
  }
  if (result.data.outputs?.result !== true) {
    console.warn('weight workflow did not confirm the write', requestId);
    return json({ ok: false, error: '表格没有确认写入（今天的日期行可能不存在）' }, 502);
  }

  return json({ ok: true, ...entry, requestId });
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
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
