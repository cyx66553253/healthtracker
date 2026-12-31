// POST /api/food — estimates the calories of a meal from a photo.
//
// Request: multipart/form-data with
//   food_photo  image file (required; the app sends a resized JPEG)
//   note        optional text such as "吃了一半" or "剩了 20%"
//
// Upstream: the "Health - Analyze Food" workflow (31967) on Alpha Intelligence.
// It only analyses (nothing is written anywhere) and returns food_type,
// kcal_per_serving (one full serving) and servings (how much was eaten,
// already adjusted for the photo and the note). Bro and Baby use the same
// workflow, each with their own API key (X-Health-User picks; default Bro).
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   FOOD_API_TOKEN       Bro's key; sent as "Authorization: Bearer <token>"
//   FOOD_API_URL         optional override of Bro's workflow endpoint
//   BABY_FOOD_API_TOKEN  Baby's key
//   BABY_FOOD_API_URL    optional override of Baby's workflow endpoint
//
// Without the user's token the function answers with a mock estimate
// ({ ok: true, mock: true }) so the UI can be tried locally.

const TARGETS = {
  bro: { url: 'https://ai.insea.io/api/workflows/31967/run', tokenEnv: 'FOOD_API_TOKEN', urlEnv: 'FOOD_API_URL' },
  baby: { url: 'https://ai.insea.io/api/workflows/31967/run', tokenEnv: 'BABY_FOOD_API_TOKEN', urlEnv: 'BABY_FOOD_API_URL' },
};
const MAX_PHOTO_BYTES = 4 * 1024 * 1024; // Vercel caps request bodies at 4.5 MB
const MAX_NOTE_LENGTH = 200;
const UPSTREAM_TIMEOUT_MS = 55_000;
const NOT_RECOGNISED = '无法识别';

export async function POST(request) {
  let form;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, error: '请求格式错误' }, 400);
  }

  const photo = form.get('food_photo');
  if (!photo || typeof photo === 'string' || !photo.size) {
    return json({ ok: false, error: '请先拍一张食物照片' }, 400);
  }
  if (photo.type && !photo.type.startsWith('image/')) {
    return json({ ok: false, error: '只支持图片文件' }, 400);
  }
  if (photo.size > MAX_PHOTO_BYTES) {
    return json({ ok: false, error: '照片太大了，请重新拍一张' }, 413);
  }
  const note = String(form.get('note') ?? '').trim().slice(0, MAX_NOTE_LENGTH);

  const user = request.headers.get('x-health-user') === 'baby' ? 'baby' : 'bro';
  const target = TARGETS[user];
  const token = process.env[target.tokenEnv];
  if (!token) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return json({ ok: true, mock: true, user, foodType: '示例食物', kcalPerServing: 250, servings: 1, note });
  }

  const upstreamForm = new FormData();
  upstreamForm.append('food_photo', photo, photo.name || 'food.jpg');
  if (note) upstreamForm.append('note', note);

  let upstream;
  try {
    upstream = await fetch(process.env[target.urlEnv] || target.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: upstreamForm,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    console.error('food upstream request failed', user, err);
    const timedOut = err?.name === 'TimeoutError';
    return json({ ok: false, error: timedOut ? '识别超时了，请再试一次' : '无法连接识别服务' }, 502);
  }

  const result = await readJson(upstream);
  const requestId = result?.request_id;

  if (upstream.status === 401 || upstream.status === 403) {
    console.error('food upstream auth failed', user, upstream.status, requestId, result?.error);
    return json({ ok: false, error: 'API token 无效或没有权限' }, 502);
  }
  if (!upstream.ok) {
    console.error('food upstream error', user, upstream.status, requestId, result?.error);
    return json({ ok: false, error: `识别服务返回 ${upstream.status}` }, 502);
  }
  if (result?.data?.status !== 'succeeded') {
    console.error('food workflow not succeeded', user, requestId, result?.data?.status, result?.error);
    return json({ ok: false, error: '识别流程没有完成，请再试一次' }, 502);
  }

  const out = result.data.outputs ?? {};
  const foodType = typeof out.food_type === 'string' ? out.food_type.trim() : '';
  const kcalPerServing = Number(out.kcal_per_serving);
  const servings = Number(out.servings);

  if (!foodType || foodType === NOT_RECOGNISED || !(kcalPerServing > 0)) {
    return json({ ok: false, code: 'not_food', error: '没认出照片里的食物，换个角度再拍一张试试' }, 422);
  }
  if (!Number.isFinite(servings) || servings < 0) {
    console.error('food workflow returned invalid servings', user, requestId, out.servings);
    return json({ ok: false, error: '识别结果不完整，请再试一次' }, 502);
  }

  return json({ ok: true, user, foodType, kcalPerServing, servings, note, requestId });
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
