// POST /api/weight — records today's weight for Bro or Baby.
//
// The browser never talks to the data API directly: this Vercel function
// forwards the request so the API token stays server-side. The app says who
// is saving in the X-Health-User header (bro | baby); anything else is Bro.
//
// Upstream workflows on Alpha Intelligence (same contract: weight_kg in,
// data.outputs.result === true only when the write is read back and confirmed):
//   Bro  — "Health - Write Weight" (31965): column B of today's row on the
//          first tab of the health Google Sheet.
//   Baby — "Health - Write Weight BB" (32006): column B of today's row on the
//          second tab of the same sheet.
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   WEIGHT_API_TOKEN       Bro's token; sent as "Authorization: Bearer <token>"
//   WEIGHT_API_URL         optional override of Bro's workflow endpoint
//   BABY_WEIGHT_API_TOKEN  Baby's token
//   BABY_WEIGHT_API_URL    optional override of Baby's workflow endpoint
//
// Without the user's token the function answers in mock mode
// ({ ok: true, mock: true }) so the UI can be tried locally.

import { kv, kvConfigured } from '../lib/kv.js';
import { weighedKey } from '../lib/reminder.js';

const TARGETS = {
  bro: { url: 'https://ai.insea.io/api/workflows/31965/run', tokenEnv: 'WEIGHT_API_TOKEN', urlEnv: 'WEIGHT_API_URL' },
  baby: { url: 'https://ai.insea.io/api/workflows/32006/run', tokenEnv: 'BABY_WEIGHT_API_TOKEN', urlEnv: 'BABY_WEIGHT_API_URL' },
};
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

  const user = request.headers.get('x-health-user') === 'baby' ? 'baby' : 'bro';
  const target = TARGETS[user];
  const token = process.env[target.tokenEnv];
  if (!token) {
    return json({ ok: true, mock: true, user, ...entry });
  }

  let upstream;
  try {
    upstream = await fetch(process.env[target.urlEnv] || target.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ weight_kg: entry.weightKg }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    console.error('weight upstream request failed', user, err);
    const timedOut = err?.name === 'TimeoutError';
    return json({ ok: false, error: timedOut ? '数据接口超时' : '无法连接数据接口' }, 502);
  }

  const result = await readJson(upstream);
  const requestId = result?.request_id;

  if (upstream.status === 401 || upstream.status === 403) {
    console.error('weight upstream auth failed', user, upstream.status, requestId, result?.error);
    return json({ ok: false, error: 'API token 无效或没有权限' }, 502);
  }
  if (!upstream.ok) {
    console.error('weight upstream error', user, upstream.status, requestId, result?.error);
    return json({ ok: false, error: `数据接口返回 ${upstream.status}` }, 502);
  }
  if (result?.data?.status !== 'succeeded') {
    console.error('weight workflow not succeeded', user, requestId, result?.data?.status, result?.error);
    return json({ ok: false, error: '写入流程没有执行完成' }, 502);
  }
  if (result.data.outputs?.result !== true) {
    console.warn('weight workflow did not confirm the write', user, requestId);
    return json({ ok: false, error: '表格没有确认写入（今天的日期行可能不存在）' }, 502);
  }

  // best effort: lets the weight reminder skip a user who has already weighed in today
  if (kvConfigured()) await kv(['SET', weighedKey(user), new Date().toISOString()]).catch((err) => console.warn('could not note the weigh-in', err));

  return json({ ok: true, user, ...entry, requestId });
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
