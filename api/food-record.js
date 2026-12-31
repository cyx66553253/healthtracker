// POST /api/food-record — adds a food card's calories to today's meal total.
//
// Request (JSON): { "calories": 270, "category": "早餐" }, for Bro or Baby
// (X-Health-User picks; default Bro). Each has their own workflow and meals:
//   Bro  — "记录卡路里" (31972): first tab; 早餐 L, 午餐 M, 其他 N.
//   Baby — "Health - Add Food BB" (32007): the "Baby" tab;
//          早餐 J, 午餐 K, 晚餐 L, 零食 M.
// Both find today's row (sheet time zone), ADD the calories to the category's
// cell and read it back. outputs.success === true only when the new value is
// confirmed. calories 0 is a preview that writes nothing.
//
// Because the workflow adds rather than overwrites, a request must never be
// retried automatically: if the result is unknown (timeout, network error),
// the user is told to check the sheet before trying again.
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   FOOD_RECORD_API_TOKEN       Bro's key; sent as "Authorization: Bearer <token>"
//   FOOD_RECORD_API_URL         optional override of Bro's workflow endpoint
//   BABY_FOOD_RECORD_API_TOKEN  Baby's key
//   BABY_FOOD_RECORD_API_URL    optional override of Baby's workflow endpoint
//
// Without the user's token the function answers in mock mode.

const TARGETS = {
  bro: {
    url: 'https://ai.insea.io/api/workflows/31972/run',
    tokenEnv: 'FOOD_RECORD_API_TOKEN',
    urlEnv: 'FOOD_RECORD_API_URL',
    categories: ['早餐', '午餐', '其他'],
  },
  baby: {
    url: 'https://ai.insea.io/api/workflows/32007/run',
    tokenEnv: 'BABY_FOOD_RECORD_API_TOKEN',
    urlEnv: 'BABY_FOOD_RECORD_API_URL',
    categories: ['早餐', '午餐', '晚餐', '零食'],
  },
};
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

  const user = request.headers.get('x-health-user') === 'baby' ? 'baby' : 'bro';
  const target = TARGETS[user];
  const calories = Number(body?.calories);
  const category = body?.category;
  if (!Number.isFinite(calories) || calories <= 0 || calories > MAX_CALORIES) {
    return json({ ok: false, error: `热量需在 1–${MAX_CALORIES} kcal 之间` }, 400);
  }
  if (!target.categories.includes(category)) {
    return json({ ok: false, error: `类别只能是${target.categories.join('、')}` }, 400);
  }

  const token = process.env[target.tokenEnv];
  if (!token) {
    await new Promise((resolve) => setTimeout(resolve, 800));
    return json({ ok: true, mock: true, user, calories, category, oldValue: null, newValue: null });
  }

  let upstream;
  try {
    upstream = await fetch(process.env[target.urlEnv] || target.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ calories, category }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    // The request may or may not have reached the workflow: never assume it failed.
    console.error('food record upstream request failed', user, err);
    return json({ ok: false, unknown: true, error: UNKNOWN_RESULT }, 502);
  }

  const result = await readJson(upstream);
  const requestId = result?.request_id;

  if (upstream.status === 401 || upstream.status === 403) {
    console.error('food record upstream auth failed', user, upstream.status, requestId, result?.error);
    return json({ ok: false, error: 'API token 无效或没有权限' }, 502);
  }
  if (!upstream.ok) {
    console.error('food record upstream error', user, upstream.status, requestId, result?.error);
    return json({ ok: false, unknown: upstream.status >= 500, error: `记录服务返回 ${upstream.status}` }, 502);
  }
  if (result?.data?.status !== 'succeeded') {
    console.error('food record workflow not succeeded', user, requestId, result?.data?.status, result?.error);
    return json({ ok: false, unknown: true, error: UNKNOWN_RESULT }, 502);
  }

  const out = result.data.outputs ?? {};
  if (out.success !== true) {
    console.warn('food record not confirmed', user, requestId, out.message);
    return json({ ok: false, error: out.message || '表格没有确认写入' }, 502);
  }

  return json({
    ok: true,
    user,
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
