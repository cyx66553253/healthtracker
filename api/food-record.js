// POST /api/food-record — adds a food card's calories to today's meal total.
//
// Request (JSON): { "calories": 270, "category": "早餐" | "午餐" | "其他" }
//
// Upstream: the "记录卡路里" workflow on Alpha Intelligence. It finds today's
// row (Singapore date) on the first tab of the health Google Sheet and ADDS
// the calories to the category's column (早餐 L, 午餐 M, 其他 N), then reads the
// cell back. outputs.success === true only when the new value is confirmed.
// calories 0 is a preview that writes nothing.
//
// Because the workflow adds rather than overwrites, a request must never be
// retried automatically: if the result is unknown (timeout, network error),
// the user is told to check the sheet before trying again.
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   FOOD_RECORD_API_TOKEN  required; sent as "Authorization: Bearer <token>"
//   FOOD_RECORD_API_URL    optional override of the workflow run endpoint
//
// Without FOOD_RECORD_API_TOKEN the function answers in mock mode.

const DEFAULT_API_URL = 'https://ai.insea.io/api/workflows/31972/run';
const CATEGORIES = ['早餐', '午餐', '其他'];
const MAX_CALORIES = 10_000;
const UPSTREAM_TIMEOUT_MS = 25_000;
const UNKNOWN_RESULT = '可能已经记上了，请先看一下表格，再决定要不要重试';

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: '请求格式错误' }, 400);
  }

  const calories = Number(body?.calories);
  const category = body?.category;
  if (!Number.isFinite(calories) || calories <= 0 || calories > MAX_CALORIES) {
    return json({ ok: false, error: `热量需在 1–${MAX_CALORIES} kcal 之间` }, 400);
  }
  if (!CATEGORIES.includes(category)) {
    return json({ ok: false, error: '类别只能是早餐、午餐或其他' }, 400);
  }

  const token = process.env.FOOD_RECORD_API_TOKEN;
  if (!token) {
    await new Promise((resolve) => setTimeout(resolve, 800));
    return json({ ok: true, mock: true, calories, category, oldValue: null, newValue: null });
  }

  let upstream;
  try {
    upstream = await fetch(process.env.FOOD_RECORD_API_URL || DEFAULT_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ calories, category }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    // The request may or may not have reached the workflow: never assume it failed.
    console.error('food record upstream request failed', err);
    return json({ ok: false, unknown: true, error: UNKNOWN_RESULT }, 502);
  }

  const result = await readJson(upstream);
  const requestId = result?.request_id;

  if (upstream.status === 401 || upstream.status === 403) {
    console.error('food record upstream auth failed', upstream.status, requestId, result?.error);
    return json({ ok: false, error: 'API token 无效或没有权限' }, 502);
  }
  if (!upstream.ok) {
    console.error('food record upstream error', upstream.status, requestId, result?.error);
    return json({ ok: false, unknown: upstream.status >= 500, error: `记录服务返回 ${upstream.status}` }, 502);
  }
  if (result?.data?.status !== 'succeeded') {
    console.error('food record workflow not succeeded', requestId, result?.data?.status, result?.error);
    return json({ ok: false, unknown: true, error: UNKNOWN_RESULT }, 502);
  }

  const out = result.data.outputs ?? {};
  if (out.success !== true) {
    console.warn('food record not confirmed', requestId, out.message);
    return json({ ok: false, error: out.message || '表格没有确认写入' }, 502);
  }

  return json({
    ok: true,
    calories,
    category,
    oldValue: toNumber(out.old_value),
    newValue: toNumber(out.new_value),
    requestId,
  });
}

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
