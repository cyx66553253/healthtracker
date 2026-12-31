import './user-switch.js';
import './food.js';
import './exercise.js';
import './gap.js';
import { rememberWeight } from './trend.js';
import { toast } from './toast.js';
import { api, holdUser, userKey } from './user.js';

const MIN_KG = 20;
const MAX_KG = 300;
const STEP_HUNDREDTHS = 5; // −/+ change the weight by 0.05 kg
const LAST_KEY = 'ht:lastWeight'; // last saved weight: the field's placeholder and the stepper's starting point

const form = document.getElementById('weight-form');
const input = document.getElementById('weight');
const submitBtn = document.getElementById('submit');
const statusEl = document.getElementById('status');

function greeting(hour) {
  if (hour < 5) return '夜深啦，早点休息';
  if (hour < 11) return '早上好';
  if (hour < 13) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

const now = new Date();
document.getElementById('today').textContent = `${now.toLocaleDateString('zh-CN', {
  month: 'long',
  day: 'numeric',
  weekday: 'long',
})} · ${greeting(now.getHours())}`;

// ---------- helpers ----------

function parseWeight(raw) {
  const text = String(raw).trim().replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value < MIN_KG || value > MAX_KG) return null;
  return value;
}

// In the field: always two decimals so the width stays steady while stepping (68.60 → 68.65).
function formatField(value) {
  return Number(value).toFixed(2);
}

// In messages: no trailing zeros (68.6 kg, 68.65 kg).
function formatKg(value) {
  return String(Number(Number(value).toFixed(2)));
}

function setStatus(message, kind) {
  statusEl.textContent = message;
  statusEl.classList.toggle('is-error', kind === 'error');
}

function setLoading(loading) {
  submitBtn.disabled = loading;
  submitBtn.classList.toggle('is-loading', loading);
}

function loadLast() {
  try {
    const last = JSON.parse(localStorage.getItem(userKey(LAST_KEY)));
    return Number.isFinite(last?.weightKg) ? last : null;
  } catch {
    return null;
  }
}

// The gray hint shows the last weight that was saved successfully.
function renderPlaceholder() {
  const last = loadLast();
  input.placeholder = last ? formatField(last.weightKg) : '0.00';
}

// ---------- stepper buttons ----------

// Move to the next 0.05 kg mark up or down, counting in hundredths to avoid float drift
// (68.62 → +68.65 / −68.60). An empty field starts from the last saved weight.
function stepWeight(current, direction) {
  const hundredths = Math.round(current * 100);
  const marks = hundredths / STEP_HUNDREDTHS;
  const nextMark = direction > 0 ? Math.floor(marks) + 1 : Math.ceil(marks) - 1;
  const next = (nextMark * STEP_HUNDREDTHS) / 100;
  return Math.min(MAX_KG, Math.max(MIN_KG, next));
}

document.querySelectorAll('.stepper').forEach((btn) => {
  btn.addEventListener('click', () => {
    const direction = Math.sign(Number(btn.dataset.step));
    const current = parseWeight(input.value) ?? loadLast()?.weightKg ?? 60;
    input.value = formatField(stepWeight(current, direction));
    setStatus('', null);
  });
});

input.addEventListener('input', () => setStatus('', null));

// ---------- submit ----------

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submitBtn.disabled) return;

  // an empty field means nothing to save yet: no error message
  if (input.value.trim() === '') return;

  const weightKg = parseWeight(input.value);
  if (weightKg === null) {
    setStatus(`请输入 ${MIN_KG}–${MAX_KG} 之间的体重，最多两位小数`, 'error');
    input.focus();
    return;
  }

  if (!navigator.onLine) {
    setStatus('当前没有网络，请联网后再保存', 'error');
    return;
  }

  input.blur(); // dismiss the iOS keyboard
  setLoading(true);
  const release = holdUser();
  setStatus('', null);

  try {
    const res = await api('/api/weight', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weightKg, recordedAt: new Date().toISOString() }),
    });

    let data = null;
    try {
      data = await res.json();
    } catch {
      // non-JSON response, handled below
    }

    if (!res.ok || !data?.ok) {
      const reason = data?.error || `服务器返回 ${res.status}`;
      setStatus(`保存失败：${reason}`, 'error');
      return;
    }

    localStorage.setItem(
      userKey(LAST_KEY),
      JSON.stringify({ weightKg: data.weightKg, recordedAt: data.recordedAt }),
    );
    renderPlaceholder();
    // the trend chart's cache gets today's weight right away
    const d = new Date();
    rememberWeight(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, data.weightKg);
    toast.success(
      '记录成功',
      data.mock ? `${formatKg(data.weightKg)} kg · 模拟模式，未写入` : `${formatKg(data.weightKg)} kg`,
    );
    input.value = '';
  } catch (err) {
    setStatus('保存失败：网络错误，请稍后再试', 'error');
    console.error(err);
  } finally {
    setLoading(false);
    release();
  }
});

renderPlaceholder();

// another user: their own last weight in the hint, a clean field
window.addEventListener('userchange', () => {
  input.value = '';
  setStatus('', null);
  renderPlaceholder();
});

// ---------- service worker ----------

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('SW register failed', err));
  });
}
