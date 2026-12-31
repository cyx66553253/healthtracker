// POST /api/exercise — records one exercise card for Bro or Baby.
// The app says who in the X-Health-User header; anything else is Bro.
//
// Bro — Request (JSON): { "exercise": "跑步机" | "哑铃弯举", "amount": 45 }
//   跑步机: minutes, at least 10, in steps of 5
//   哑铃弯举: sets, a whole number, at least 1
//   amount is exactly the value on the card; it is passed through unchanged.
//   Upstream "Add Exercise" (31976) finds today's row on the first tab and
//   OVERWRITES the exercise's cell with a ratio it computes itself (跑步机
//   minutes ÷ 60 → H, 哑铃弯举 sets × 0.05 → I). Resending the same value is safe.
//
// Baby — Request (JSON): { "exercise": "健身房" | "走路", "amount": 30 }
//   健身房: kcal, a whole number from 1 to 3000 → sent as 运动消耗
//   走路: minutes, at least 10, in steps of 5 → 14 kcal per 5 minutes, sent as 走路消耗
//   Upstream "Add Exercise BB" (32008) takes { exercise: 运动消耗 | 走路消耗,
//   amount: kcal } and ADDS the kcal to today's row on the "Baby" tab (H 运动消耗,
//   I 走路消耗). A repeat counts twice, so an unknown result is never retried.
//
// Both answer outputs.success === true only when the write is confirmed;
// invalid amounts are rejected before the sheet is touched.
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   EXERCISE_API_TOKEN       Bro's key; sent as "Authorization: Bearer <token>"
//   EXERCISE_API_URL         optional override of Bro's workflow endpoint
//   BABY_EXERCISE_API_TOKEN  Baby's key
//   BABY_EXERCISE_API_URL    optional override of Baby's workflow endpoint
//
// Without the user's token the function answers in mock mode.

const UPSTREAM_TIMEOUT_MS = 25_000;
const RESEND_SAFE = '没有收到确认，可以直接再点一次（会写成同样的数值，不会重复）';
const MAYBE_RECORDED = '没有收到确认，可能已经记上了，请先看一下表格，再决定要不要重试';

const TARGETS = {
  bro: {
    url: 'https://ai.insea.io/api/workflows/31976/run',
    tokenEnv: 'EXERCISE_API_TOKEN',
    urlEnv: 'EXERCISE_API_URL',
    unknown: RESEND_SAFE,
    names: '跑步机或哑铃弯举',
    rules: {
      跑步机: { min: 10, step: 5, max: 600, hint: '跑步机从 10 分钟起，每 5 分钟一档' },
      哑铃弯举: { min: 1, step: 1, max: 300, hint: '哑铃弯举至少 1 组，按整组计' },
    },
  },
  baby: {
    url: 'https://ai.insea.io/api/workflows/32008/run',
    tokenEnv: 'BABY_EXERCISE_API_TOKEN',
    urlEnv: 'BABY_EXERCISE_API_URL',
    unknown: MAYBE_RECORDED,
    names: '健身房或走路',
    rules: {
      健身房: { min: 1, step: 1, max: 3000, hint: '健身房请填 1–3000 kcal 的整数', upstream: '运动消耗', kcal: (kcal) => kcal },
      走路: { min: 10, step: 5, max: 600, hint: '走路从 10 分钟起，每 5 分钟一档', upstream: '走路消耗', kcal: (minutes) => (minutes / 5) * 14 },
    },
  },
};

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: '请求格式错误' }, 400);
  }

  const user = request.headers.get('x-health-user') === 'baby' ? 'baby' : 'bro';
  const target = TARGETS[user];
  const exercise = body?.exercise;
  const rule = target.rules[exercise];
  if (!rule) {
    return json({ ok: false, error: `运动类型只能是${target.names}` }, 400);
  }
  const amount = Number(body?.amount);
  if (!Number.isInteger(amount) || amount < rule.min || amount > rule.max || amount % rule.step !== 0) {
    return json({ ok: false, error: rule.hint }, 400);
  }

  // Bro's card value goes through unchanged; Baby's becomes kcal for her workflow
  const kcal = rule.kcal ? Math.round(rule.kcal(amount) * 100) / 100 : null;
  const upstreamBody = rule.upstream ? { exercise: rule.upstream, amount: kcal } : { exercise, amount };

  const token = process.env[target.tokenEnv];
  if (!token) {
    await new Promise((resolve) => setTimeout(resolve, 900));
    return json({ ok: true, mock: true, user, exercise, amount, kcal, ratio: null, cell: null, date: null });
  }

  let upstream;
  try {
    upstream = await fetch(process.env[target.urlEnv] || target.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(upstreamBody),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    // the request may or may not have reached the workflow
    console.error('exercise upstream request failed', user, err);
    return json({ ok: false, unknown: true, error: target.unknown }, 502);
  }

  const result = await readJson(upstream);
  const requestId = result?.request_id;

  if (upstream.status === 401 || upstream.status === 403) {
    console.error('exercise upstream auth failed', user, upstream.status, requestId, result?.error);
    return json({ ok: false, error: 'API token 无效或没有权限' }, 502);
  }
  if (!upstream.ok || result?.data?.status !== 'succeeded') {
    console.error('exercise upstream error', user, upstream.status, requestId, result?.data?.status, result?.error);
    return json({ ok: false, unknown: true, error: target.unknown }, 502);
  }

  const out = result.data.outputs ?? {};
  if (out.success !== true) {
    console.warn('exercise not written', user, requestId, out.message);
    return json({ ok: false, error: out.message || '表格没有确认写入' }, 502);
  }

  return json({
    ok: true,
    user,
    exercise,
    amount,
    kcal,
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
