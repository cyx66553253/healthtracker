// 偏好设置 (the gear at the top right). One preference so far:
//   推送 → 记录体重: on by default at 08:30; the time moves in 15-minute steps;
//   switching it off keeps the chosen time.
//
// Reminders are Web Push from the server (an iPhone Home Screen web app cannot
// schedule a notification by itself). This file asks for notification
// permission (only ever on a tap), subscribes the phone, and keeps the server's
// copy (/api/push) in step with the switch, the time, the time zone and the
// current user. The 15-minute cron in /api/push-cron sends the reminders.

import { api } from './user.js';
import { toast } from './toast.js';

const PREFS_KEY = 'ht:prefs'; // per phone, not per user
const DEFAULTS = { enabled: true, time: '08:30' };
const STEP_MIN = 15;
const SHEET_ANIMATION_MS = 320;

const $ = (id) => document.getElementById(id);
const sheet = $('settings-sheet');
const toggle = $('reminder-toggle');
const sub = $('reminder-sub');
const timeRow = $('reminder-time-row');
const timeOut = $('reminder-time');
const statusText = $('reminder-status-text');
const allowBtn = $('reminder-allow');
const testBtn = $('reminder-test');

const state = { subscription: null, busy: false, publicKey: null, keyError: '' };

// ---------- preferences ----------

function loadPrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY))?.weightReminder;
    return {
      enabled: typeof saved?.enabled === 'boolean' ? saved.enabled : DEFAULTS.enabled,
      time: /^\d{2}:\d{2}$/.test(saved?.time) ? saved.time : DEFAULTS.time,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

let prefs = loadPrefs();

function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ weightReminder: prefs }));
  } catch {
    // the switch still works for this visit
  }
}

const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m) => {
  const day = 24 * 60;
  const n = ((m % day) + day) % day;
  return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
};

// ---------- push support ----------

const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Singapore';

function urlBase64ToBytes(base64) {
  const padded = base64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

async function existingSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

// The server's push key, fetched when the sheet opens so that a tap on
// 允许通知 can go straight to the permission prompt.
async function loadPublicKey() {
  if (state.publicKey) return;
  try {
    const res = await api('/api/push');
    const data = await res.json().catch(() => null);
    if (res.ok && data?.publicKey) state.publicKey = data.publicKey;
    else state.keyError = data?.error || '推送还没有配置好';
  } catch {
    state.keyError = '连不上服务器，联网后再试';
  }
}

// Only call from a tap: iOS shows the permission prompt for user gestures only,
// so nothing is awaited before it.
async function subscribe() {
  if (!state.publicKey) throw new Error(state.keyError || '推送还没有配置好');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return null;
  const reg = await navigator.serviceWorker.ready;
  return (
    (await reg.pushManager.getSubscription()) ??
    reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(state.publicKey) })
  );
}

// Sends this phone's reminder settings to the server.
async function syncServer({ test = false } = {}) {
  if (!state.subscription) return { ok: false };
  const res = await api('/api/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: state.subscription.toJSON(), enabled: prefs.enabled, time: prefs.time, tz: timeZone(), test }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(data?.error || `保存失败（${res.status}）`);
  return data;
}

let syncTimer;
function syncSoon() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncServer().catch((err) => toast.error('推送设置没保存上', err.message));
  }, 600);
}

// ---------- UI ----------

function render() {
  toggle.checked = prefs.enabled;
  timeOut.textContent = prefs.time;
  timeRow.hidden = !prefs.enabled;
  sub.textContent = prefs.enabled ? `每天 ${prefs.time} 提醒你记录体重` : `已关闭 · 时间仍是 ${prefs.time}`;

  allowBtn.hidden = true;
  testBtn.hidden = true;
  let text = '';
  if (!pushSupported()) {
    text = isIOS() && !standalone()
      ? '要收到推送，请从主屏幕上的 Health 打开（需要 iOS 16.4 或更高版本）'
      : '这个浏览器不支持推送通知';
  } else if (Notification.permission === 'denied') {
    text = '通知权限被关掉了：到 iPhone「设置 → 通知 → Health」里打开';
  } else if (!state.subscription) {
    if (prefs.enabled) {
      text = '还差一步：允许 Health 给你发通知';
      allowBtn.hidden = false;
    }
  } else if (prefs.enabled) {
    text = '推送已开启，到点会收到 Health 的通知';
    testBtn.hidden = false;
  }
  statusText.textContent = text;
  statusText.hidden = !text;
  allowBtn.disabled = state.busy;
  testBtn.disabled = state.busy;
}

async function refreshSubscription() {
  try {
    state.subscription = await existingSubscription();
  } catch {
    state.subscription = null;
  }
}

async function openSheet() {
  sheet.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.add('is-open')));
  render();
  await Promise.all([refreshSubscription(), pushSupported() ? loadPublicKey() : null]);
  render();
}

function closeSheet() {
  if (sheet.hidden) return;
  sheet.classList.remove('is-open');
  setTimeout(() => {
    sheet.hidden = true;
  }, SHEET_ANIMATION_MS);
}

toggle.addEventListener('change', () => {
  prefs.enabled = toggle.checked;
  savePrefs();
  render();
  syncSoon();
});

function shiftTime(direction) {
  prefs.time = toTime(toMinutes(prefs.time) + direction * STEP_MIN);
  savePrefs();
  render();
  syncSoon();
}
$('reminder-earlier').addEventListener('click', () => shiftTime(-1));
$('reminder-later').addEventListener('click', () => shiftTime(1));

allowBtn.addEventListener('click', async () => {
  state.busy = true;
  render();
  try {
    state.subscription = await subscribe();
    if (state.subscription) {
      await syncServer();
      toast.success('推送开好啦', `每天 ${prefs.time} 提醒你记录体重`);
    } else if (Notification.permission === 'denied') {
      toast.info('没有开启通知', '以后可以在 iPhone 设置里打开');
    }
  } catch (err) {
    console.error(err);
    toast.error('没能开启推送', err.message || '请稍后再试');
  } finally {
    state.busy = false;
    render();
  }
});

testBtn.addEventListener('click', async () => {
  state.busy = true;
  render();
  try {
    await syncServer({ test: true });
    toast.success('测试通知已发出', '几秒内会收到');
  } catch (err) {
    toast.error('测试通知没发出去', err.message);
  } finally {
    state.busy = false;
    render();
  }
});

$('settings-btn').addEventListener('click', openSheet);
sheet.querySelectorAll('[data-close]').forEach((node) => node.addEventListener('click', closeSheet));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !sheet.hidden) closeSheet();
});

// Keep the server's copy fresh on every launch (the phone's subscription, time
// zone and user can change), and greet whoever is using the app now.
async function syncOnLaunch() {
  if (!pushSupported() || Notification.permission !== 'granted') return;
  await refreshSubscription();
  if (state.subscription) syncServer().catch((err) => console.warn('push sync failed', err));
}
window.addEventListener('load', () => setTimeout(syncOnLaunch, 1500));
window.addEventListener('userchange', () => {
  if (state.subscription) syncSoon();
});
