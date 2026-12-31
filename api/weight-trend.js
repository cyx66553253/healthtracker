// GET /api/weight-trend — every recorded weight, for the trend chart.
//
// Upstream: the "Health - Return Trend" workflow on Alpha Intelligence. It only
// READS the health Google Sheet (first tab, columns A and B) and returns
// outputs.records = [{ date: "YYYY-MM-DD", weight_kg: 69.8 }, ...] for every
// row that has both a date and a weight. No inputs, nothing is written.
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   WEIGHT_TREND_API_TOKEN  required; sent as "Authorization: Bearer <token>"
//   WEIGHT_TREND_API_URL    optional override of the workflow run endpoint
//
// Without WEIGHT_TREND_API_TOKEN the function answers with mock records.

const DEFAULT_API_URL = 'https://ai.insea.io/api/workflows/32001/run';
const UPSTREAM_TIMEOUT_MS = 25_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET() {
  const token = process.env.WEIGHT_TREND_API_TOKEN;
  if (!token) {
    await new Promise((resolve) => setTimeout(resolve, 900));
    return json({ ok: true, mock: true, records: mockRecords() });
  }

  let upstream;
  try {
    upstream = await fetch(process.env.WEIGHT_TREND_API_URL || DEFAULT_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: '{}',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    console.error('weight trend upstream request failed', err);
    const timedOut = err?.name === 'TimeoutError';
    return json({ ok: false, error: timedOut ? '读取超时了，再试一次吧' : '连不上数据服务' }, 502);
  }

  const result = await readJson(upstream);
  const requestId = result?.request_id;

  if (upstream.status === 401 || upstream.status === 403) {
    console.error('weight trend upstream auth failed', upstream.status, requestId, result?.error);
    return json({ ok: false, error: 'API token 无效或没有权限' }, 502);
  }
  if (!upstream.ok || result?.data?.status !== 'succeeded') {
    console.error('weight trend upstream error', upstream.status, requestId, result?.data?.status, result?.error);
    return json({ ok: false, error: '没能读到体重记录，再试一次吧' }, 502);
  }

  const raw = result.data.outputs?.records;
  if (!Array.isArray(raw)) {
    console.error('weight trend returned no records', requestId, result.data.outputs);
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

  return json({ ok: true, records, requestId });
}

function mockRecords() {
  const out = [];
  const start = new Date(Date.UTC(2026, 11, 14));
  let w = 69.8;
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
