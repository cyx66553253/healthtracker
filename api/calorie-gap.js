// GET /api/calorie-gap — how much can I still eat today? For Bro or Baby
// (the app says who in the X-Health-User header; anything else is Bro).
//
// Upstream workflows on Alpha Intelligence. Both only READ the health Google
// Sheet: today's column C (卡路里变化, sheet time zone). A negative value
// becomes a positive deficit, otherwise 0; "with regular exercise" adds 250 kcal.
// No inputs, nothing is written, so they are safe to call and to retry.
//   Bro  — "Health - Check Calorie Deficit" (31980): first tab.
//   Baby — "Health - Check Calorie Deficit BB" (32012): the "Baby" tab.
// The numbers are rounded to whole kcal here (the sheet can give 1751.1999…).
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   CALORIE_GAP_API_TOKEN       Bro's key; sent as "Authorization: Bearer <token>"
//   CALORIE_GAP_API_URL         optional override of Bro's workflow endpoint
//   BABY_CALORIE_GAP_API_TOKEN  Baby's key
//   BABY_CALORIE_GAP_API_URL    optional override of Baby's workflow endpoint
//
// Without the user's token the function answers with mock numbers.

const UPSTREAM_TIMEOUT_MS = 25_000;
const TARGETS = {
  bro: { url: 'https://ai.insea.io/api/workflows/31980/run', tokenEnv: 'CALORIE_GAP_API_TOKEN', urlEnv: 'CALORIE_GAP_API_URL', mock: [820, 1070] },
  baby: { url: 'https://ai.insea.io/api/workflows/32012/run', tokenEnv: 'BABY_CALORIE_GAP_API_TOKEN', urlEnv: 'BABY_CALORIE_GAP_API_URL', mock: [560, 810] },
};

export async function GET(request) {
  const user = request?.headers?.get('x-health-user') === 'baby' ? 'baby' : 'bro';
  const target = TARGETS[user];
  const token = process.env[target.tokenEnv];
  if (!token) {
    await new Promise((resolve) => setTimeout(resolve, 900));
    return json({ ok: true, mock: true, user, deficit: target.mock[0], withExercise: target.mock[1] });
  }

  let upstream;
  try {
    upstream = await fetch(process.env[target.urlEnv] || target.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: '{}',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    console.error('calorie gap upstream request failed', user, err);
    const timedOut = err?.name === 'TimeoutError';
    return json({ ok: false, error: timedOut ? '计算超时了，再试一次吧' : '连不上计算服务' }, 502);
  }

  const result = await readJson(upstream);
  const requestId = result?.request_id;

  if (upstream.status === 401 || upstream.status === 403) {
    console.error('calorie gap upstream auth failed', user, upstream.status, requestId, result?.error);
    return json({ ok: false, error: 'API token 无效或没有权限' }, 502);
  }
  if (!upstream.ok || result?.data?.status !== 'succeeded') {
    console.error('calorie gap upstream error', user, upstream.status, requestId, result?.data?.status, result?.error);
    return json({ ok: false, error: '今天的数据还没算出来，可能表格里还没有今天这一行' }, 502);
  }

  const out = result.data.outputs ?? {};
  const deficit = Number(out.calorie_deficit);
  const withExercise = Number(out.calorie_deficit_with_regular_exercise);
  if (!Number.isFinite(deficit) || !Number.isFinite(withExercise)) {
    console.error('calorie gap returned no numbers', user, requestId, out);
    return json({ ok: false, error: '没有拿到今天的热量数据' }, 502);
  }

  // whole kcal: 1751.1999… → 1751
  return json({ ok: true, user, deficit: Math.round(deficit), withExercise: Math.round(withExercise), requestId });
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
