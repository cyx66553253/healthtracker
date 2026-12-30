// POST /api/exercise — sets today's total for one exercise.
//
// Request (JSON): { "exercise": "跑步机" | "哑铃弯举", "amount": 45 }
//   跑步机: minutes, at least 10, in steps of 5
//   哑铃弯举: sets, a whole number, at least 1
// amount is today's running total, so these limits are wider than one card's.
//
// Upstream: the "Add Exercise" workflow on Alpha Intelligence. It finds today's
// row (Singapore date) on the first tab of the health Google Sheet and
// OVERWRITES the exercise's cell with a ratio: 跑步机 minutes ÷ 60 → column H,
// 哑铃弯举 sets ÷ 5 → column J. outputs.success === true only when the write
// is confirmed. Invalid amounts are rejected before the sheet is touched.
//
// Because it overwrites, the app sends today's running total (what this phone
// already recorded today + the new card), and resending the same total is safe.
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   EXERCISE_API_TOKEN  required; sent as "Authorization: Bearer <token>"
//   EXERCISE_API_URL    optional override of the workflow run endpoint
//
// Without EXERCISE_API_TOKEN the function answers in mock mode.

const DEFAULT_API_URL = 'https://ai.insea.io/api/workflows/31976/run';
const UPSTREAM_TIMEOUT_MS = 25_000;
const RULES = {
  跑步机: { min: 10, step: 5, max: 600, unit: '分钟', hint: '跑步机从 10 分钟起，每 5 分钟一档' },
  哑铃弯举: { min: 1, step: 1, max: 300, unit: '组', hint: '哑铃弯举至少 1 组，按整组计' },
};

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: '请求格式错误' }, 400);
  }

  const exercise = body?.exercise;
  const rule = RULES[exercise];
  if (!rule) {
    return json({ ok: false, error: '运动类型只能是跑步机或哑铃弯举' }, 400);
  }
  const amount = Number(body?.amount);
  if (!Number.isInteger(amount) || amount < rule.min || amount > rule.max || amount % rule.step !== 0) {
    return json({ ok: false, error: rule.hint }, 400);
  }

  const token = process.env.EXERCISE_API_TOKEN;
  if (!token) {
    await new Promise((resolve) => setTimeout(resolve, 900));
    return json({ ok: true, mock: true, exercise, amount, ratio: null, cell: null, date: null });
  }

  let upstream;
  try {
    upstream = await fetch(process.env.EXERCISE_API_URL || DEFAULT_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ exercise, amount }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    console.error('exercise upstream request failed', err);
    return json({ ok: false, unknown: true, error: '没有收到确认，可以直接再点一次（会写成同样的总量，不会重复）' }, 502);
  }

  const result = await readJson(upstream);
  const requestId = result?.request_id;

  if (upstream.status === 401 || upstream.status === 403) {
    console.error('exercise upstream auth failed', upstream.status, requestId, result?.error);
    return json({ ok: false, error: 'API token 无效或没有权限' }, 502);
  }
  if (!upstream.ok || result?.data?.status !== 'succeeded') {
    console.error('exercise upstream error', upstream.status, requestId, result?.data?.status, result?.error);
    return json({ ok: false, unknown: true, error: '没有收到确认，可以直接再点一次（会写成同样的总量，不会重复）' }, 502);
  }

  const out = result.data.outputs ?? {};
  if (out.success !== true) {
    console.warn('exercise not written', requestId, out.message);
    return json({ ok: false, error: out.message || '表格没有确认写入' }, 502);
  }

  return json({
    ok: true,
    exercise,
    amount,
    ratio: Number.isFinite(Number(out.ratio)) ? Number(out.ratio) : null,
    cell: typeof out.cell === 'string' ? out.cell : null,
    date: typeof out.date === 'string' ? out.date : null,
    requestId,
  });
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
