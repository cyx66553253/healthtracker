// GET /api/calorie-gap — how much can I still eat today?
//
// Upstream: the "Health - Check Calorie Deficit" workflow on Alpha Intelligence.
// It only READS the health Google Sheet: today's column C (卡路里变化, by
// Singapore date). A negative value becomes a positive deficit, otherwise 0;
// "with regular exercise" adds 250 kcal. No inputs, nothing is written, so it
// is safe to call and to retry.
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   CALORIE_GAP_API_TOKEN  required; sent as "Authorization: Bearer <token>"
//   CALORIE_GAP_API_URL    optional override of the workflow run endpoint
//
// Without CALORIE_GAP_API_TOKEN the function answers with mock numbers.

const DEFAULT_API_URL = 'https://ai.insea.io/api/workflows/31980/run';
const UPSTREAM_TIMEOUT_MS = 25_000;

export async function GET() {
  const token = process.env.CALORIE_GAP_API_TOKEN;
  if (!token) {
    await new Promise((resolve) => setTimeout(resolve, 900));
    return json({ ok: true, mock: true, deficit: 820, withExercise: 1070 });
  }

  let upstream;
  try {
    upstream = await fetch(process.env.CALORIE_GAP_API_URL || DEFAULT_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: '{}',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    console.error('calorie gap upstream request failed', err);
    const timedOut = err?.name === 'TimeoutError';
    return json({ ok: false, error: timedOut ? '计算超时了，再试一次吧' : '连不上计算服务' }, 502);
  }

  const result = await readJson(upstream);
  const requestId = result?.request_id;

  if (upstream.status === 401 || upstream.status === 403) {
    console.error('calorie gap upstream auth failed', upstream.status, requestId, result?.error);
    return json({ ok: false, error: 'API token 无效或没有权限' }, 502);
  }
  if (!upstream.ok || result?.data?.status !== 'succeeded') {
    console.error('calorie gap upstream error', upstream.status, requestId, result?.data?.status, result?.error);
    return json({ ok: false, error: '今天的数据还没算出来，可能表格里还没有今天这一行' }, 502);
  }

  const out = result.data.outputs ?? {};
  const deficit = Number(out.calorie_deficit);
  const withExercise = Number(out.calorie_deficit_with_regular_exercise);
  if (!Number.isFinite(deficit) || !Number.isFinite(withExercise)) {
    console.error('calorie gap returned no numbers', requestId, out);
    return json({ ok: false, error: '没有拿到今天的热量数据' }, 502);
  }

  return json({ ok: true, deficit, withExercise, requestId });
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
