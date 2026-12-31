// GET /api/weight-trend — every recorded weight, for the trend chart, for
// Bro or Baby (the app says who in the X-Health-User header; anything else is Bro).
//
// Upstream workflows on Alpha Intelligence. Both only READ the health Google
// Sheet (columns A and B) and return outputs.records =
// [{ date: "YYYY-MM-DD", weight_kg: 69.8 }, ...] for every row that has both
// a date and a weight. No inputs, nothing is written.
//   Bro  — "Health - Return Trend" (32001): first tab.
//   Baby — "Health - Return Trend BB" (32009): second tab.
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   WEIGHT_TREND_API_TOKEN       Bro's token; sent as "Authorization: Bearer <token>"
//   WEIGHT_TREND_API_URL         optional override of Bro's workflow endpoint
//   BABY_WEIGHT_TREND_API_TOKEN  Baby's token
//   BABY_WEIGHT_TREND_API_URL    optional override of Baby's workflow endpoint
//
// Without the user's token the function answers with mock records.

const TARGETS = {
  bro: { url: 'https://ai.insea.io/api/workflows/32001/run', tokenEnv: 'WEIGHT_TREND_API_TOKEN', urlEnv: 'WEIGHT_TREND_API_URL', mockStart: 69.8 },
  baby: { url: 'https://ai.insea.io/api/workflows/32009/run', tokenEnv: 'BABY_WEIGHT_TREND_API_TOKEN', urlEnv: 'BABY_WEIGHT_TREND_API_URL', mockStart: 55.6 },
};
const UPSTREAM_TIMEOUT_MS = 25_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request) {
  const user = request?.headers?.get('x-health-user') === 'baby' ? 'baby' : 'bro';
  const target = TARGETS[user];
  const token = process.env[target.tokenEnv];
  if (!token) {
    await new Promise((resolve) => setTimeout(resolve, 900));
    return json({ ok: true, mock: true, user, records: mockRecords(target.mockStart) });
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
    console.error('weight trend upstream request failed', user, err);
    const timedOut = err?.name === 'TimeoutError';
    return json({ ok: false, error: timedOut ? '读取超时了，再试一次吧' : '连不上数据服务' }, 502);
  }

  const result = await readJson(upstream);
  const requestId = result?.request_id;

  if (upstream.status === 401 || upstream.status === 403) {
    console.error('weight trend upstream auth failed', user, upstream.status, requestId, result?.error);
    return json({ ok: false, error: 'API token 无效或没有权限' }, 502);
  }
  if (!upstream.ok || result?.data?.status !== 'succeeded') {
    console.error('weight trend upstream error', user, upstream.status, requestId, result?.data?.status, result?.error);
    return json({ ok: false, error: '没能读到体重记录，再试一次吧' }, 502);
  }

  const raw = result.data.outputs?.records;
  if (!Array.isArray(raw)) {
    console.error('weight trend returned no records', user, requestId, result.data.outputs);
    return json({ ok: false, error: '没能读到体重记录' }, 502);
  }

  // keep well-formed rows only, one per date (the last one wins), oldest first
  const byDate = new Map();
  for (const row of raw) {
    const date = typeof row?.date === 'string' ? row.date.trim() : '';
    const weightKg = Number(row?.weight_kg);
    if (DATE_RE.test(date) && Number.isFinite(weightKg) && weightKg > 0) byDate.set(date, weightKg);
  }
  const records = [...byDate]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, weightKg]) => ({ date, weightKg }));

  return json({ ok: true, user, records, requestId });
}

function mockRecords(startKg) {
  const out = [];
  const start = new Date(Date.UTC(2026, 11, 14));
  let w = startKg;
  for (let i = 0; i < 18; i += 1) {
    const d = new Date(start.getTime() + i * 86_400_000);
    out.push({ date: d.toISOString().slice(0, 10), weightKg: Math.round(w * 20) / 20 });
    w += Math.sin(i * 1.3) * 0.25 - 0.08;
  }
  return out;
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
