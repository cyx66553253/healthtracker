// /api/push — the phone's weight-reminder subscription.
//
//   GET     → { publicKey }  the VAPID key the phone subscribes with
//   POST    { subscription, enabled, time: "08:30", tz, test? }
//           saves (or updates) this phone's reminder; with test: true it also
//           sends a notification right away so the setup can be checked
//   DELETE  { endpoint } forgets this phone
//
// The user (Bro / Baby) comes from the X-Health-User header, so the reminder
// greets whoever last used this phone. Stored in Upstash Redis (see lib/kv.js);
// the 15-minute cron in /api/push-cron sends the reminders.

import { kv, kvConfigured } from '../lib/kv.js';
import { isPushEndpoint, sendPush, vapidFromEnv } from '../lib/webpush.js';
import { SUBS_KEY, isTimeZone, reminderMessage, subId, subKey, toMinutes } from '../lib/reminder.js';

const MAX_SUBSCRIPTIONS = 50; // a family app; anything more is abuse

export async function GET() {
  const vapid = vapidFromEnv();
  if (!vapid) return json({ ok: false, error: '推送还没有配置好（缺少 VAPID 密钥）' }, 503);
  return json({ ok: true, publicKey: vapid.publicKey });
}

export async function POST(request) {
  const vapid = vapidFromEnv();
  if (!vapid) return json({ ok: false, error: '推送还没有配置好（缺少 VAPID 密钥）' }, 503);
  if (!kvConfigured() && process.env.VERCEL) return json({ ok: false, error: '推送还没有配置好（缺少存储）' }, 503);

  const body = await request.json().catch(() => null);
  const sub = body?.subscription;
  const endpoint = sub?.endpoint;
  const keys = sub?.keys;
  if (!isPushEndpoint(endpoint) || typeof keys?.p256dh !== 'string' || typeof keys?.auth !== 'string') {
    return json({ ok: false, error: '推送订阅无效' }, 400);
  }
  const time = String(body?.time ?? '');
  const minutes = toMinutes(time);
  if (!Number.isFinite(minutes) || minutes >= 24 * 60 || minutes % 15 !== 0) {
    return json({ ok: false, error: '提醒时间需按 15 分钟一档' }, 400);
  }
  const tz = isTimeZone(body?.tz) ? body.tz : 'Asia/Singapore';
  const user = request.headers.get('x-health-user') === 'baby' ? 'baby' : 'bro';

  const id = subId(endpoint);
  try {
    const [existingRaw, count] = await kv(['GET', subKey(id)], ['SCARD', SUBS_KEY]);
    const existing = existingRaw ? JSON.parse(existingRaw) : null;
    if (!existing && count >= MAX_SUBSCRIPTIONS) return json({ ok: false, error: '订阅太多了' }, 429);
    const record = {
      endpoint,
      keys: { p256dh: keys.p256dh, auth: keys.auth },
      enabled: body?.enabled !== false,
      time,
      tz,
      user,
      // at most one reminder per day, even if the time is changed back and forth
      lastSent: existing?.lastSent ?? null,
      updatedAt: new Date().toISOString(),
    };
    await kv(['SET', subKey(id), JSON.stringify(record)], ['SADD', SUBS_KEY, id]);

    if (body?.test) {
      const result = await sendPush(record, { title: '推送开好啦', body: `每天 ${time} 提醒你记录体重`, tag: 'weight-reminder-test', url: '/' }, vapid, { ttl: 600, urgency: 'high' });
      if (result.gone) await kv(['DEL', subKey(id)], ['SREM', SUBS_KEY, id]);
      if (!result.ok) {
        console.error('test push failed', result.status, result.detail);
        return json({ ok: false, error: `测试通知没发出去（${result.status}）` }, 502);
      }
    }
    return json({ ok: true, enabled: record.enabled, time, tz, user });
  } catch (err) {
    console.error('push subscribe failed', err);
    return json({ ok: false, error: '保存推送设置失败，请稍后再试' }, 502);
  }
}

export async function DELETE(request) {
  const body = await request.json().catch(() => null);
  if (!isPushEndpoint(body?.endpoint)) return json({ ok: false, error: '推送订阅无效' }, 400);
  const id = subId(body.endpoint);
  try {
    await kv(['DEL', subKey(id)], ['SREM', SUBS_KEY, id]);
    return json({ ok: true });
  } catch (err) {
    console.error('push unsubscribe failed', err);
    return json({ ok: false, error: '操作失败，请稍后再试' }, 502);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
