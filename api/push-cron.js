// GET /api/push-cron — runs every 15 minutes (vercel.json "crons").
//
// For every saved phone whose reminder is on: once its local time reaches the
// chosen time (within the next hour, in case a run is late), send today's
// weight reminder — unless that user has already recorded a weight today.
// Each phone gets at most one reminder per local day. Phones whose
// subscription has expired (404 / 410) are forgotten.
//
// Vercel calls it with "Authorization: Bearer <CRON_SECRET>"; anything else is refused.

import { kv } from '../lib/kv.js';
import { sendPush, vapidFromEnv } from '../lib/webpush.js';
import { SUBS_KEY, localClock, reminderMessage, subKey, toMinutes, weighedKey } from '../lib/reminder.js';

const CATCH_UP_MINUTES = 60;

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return json({ ok: false, error: 'unauthorized' }, 401);
  }
  const vapid = vapidFromEnv();
  if (!vapid) return json({ ok: false, error: 'VAPID keys missing' }, 503);

  const summary = { checked: 0, sent: 0, skippedWeighed: 0, removed: 0, failed: 0 };
  const now = new Date();
  try {
    const [ids] = await kv(['SMEMBERS', SUBS_KEY]);
    if (!ids?.length) return json({ ok: true, ...summary });
    const raws = await kv(...ids.map((id) => ['GET', subKey(id)]));
    const users = [...new Set(raws.filter(Boolean).map((r) => JSON.parse(r).user))];
    const weighedRaw = users.length ? await kv(...users.map((u) => ['GET', weighedKey(u)])) : [];
    const weighedAt = Object.fromEntries(users.map((u, i) => [u, weighedRaw[i]]));

    for (const [i, id] of ids.entries()) {
      const raw = raws[i];
      if (!raw) {
        await kv(['SREM', SUBS_KEY, id]);
        continue;
      }
      const rec = JSON.parse(raw);
      summary.checked += 1;
      if (!rec.enabled) continue;

      const { date, minutes } = localClock(rec.tz, now);
      const due = toMinutes(rec.time);
      if (rec.lastSent === date || minutes < due || minutes >= due + CATCH_UP_MINUTES) continue;

      // already weighed today: no need to nag
      const w = weighedAt[rec.user];
      if (w && localClock(rec.tz, new Date(w)).date === date) {
        rec.lastSent = date;
        await kv(['SET', subKey(id), JSON.stringify(rec)]);
        summary.skippedWeighed += 1;
        continue;
      }

      const result = await sendPush(rec, reminderMessage(rec.user), vapid, { topic: 'weight-reminder' }).catch((err) => ({ ok: false, status: 0, detail: String(err) }));
      if (result.ok) {
        rec.lastSent = date;
        await kv(['SET', subKey(id), JSON.stringify(rec)]);
        summary.sent += 1;
      } else if (result.gone) {
        await kv(['DEL', subKey(id)], ['SREM', SUBS_KEY, id]);
        summary.removed += 1;
      } else {
        console.error('reminder push failed', id, result.status, result.detail);
        summary.failed += 1;
      }
    }
    return json({ ok: true, ...summary });
  } catch (err) {
    console.error('push cron failed', err);
    return json({ ok: false, error: String(err?.message ?? err), ...summary }, 500);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
