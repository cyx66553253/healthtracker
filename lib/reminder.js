// Shared by /api/push and /api/push-cron: how reminders are stored and worded.
//
// Redis keys (all under ht:push:)
//   ht:push:subs              set of subscription ids
//   ht:push:sub:<id>          JSON { endpoint, keys, enabled, time, tz, user, lastSent, updatedAt }
//   ht:push:weighed:<user>    ISO time of that user's last saved weight

import { createHash } from 'node:crypto';

export const SUBS_KEY = 'ht:push:subs';
export const subKey = (id) => `ht:push:sub:${id}`;
export const weighedKey = (user) => `ht:push:weighed:${user}`;
export const subId = (endpoint) => createHash('sha256').update(endpoint).digest('hex').slice(0, 32);

export const USER_NAMES = { bro: 'Bro', baby: 'Baby' };

export function reminderMessage(user) {
  const name = USER_NAMES[user] ?? '';
  return {
    title: '该记体重啦',
    body: `${name ? `${name}，` : ''}站上体重秤，记一下今天的体重吧～`,
    tag: 'weight-reminder',
    url: '/',
  };
}

// "08:30" → 510
export const toMinutes = (time) => {
  const m = /^(\d{2}):(\d{2})$/.exec(String(time));
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

export function isTimeZone(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// The date (YYYY-MM-DD) and minutes since midnight of `at` in a time zone.
export function localClock(tz, at = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}
