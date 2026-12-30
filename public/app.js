import './food.js';

const MIN_KG = 20;
const MAX_KG = 300;
const LAST_KEY = 'ht:lastWeight';

const form = document.getElementById('weight-form');
const input = document.getElementById('weight');
const submitBtn = document.getElementById('submit');
const statusEl = document.getElementById('status');
const lastEl = document.getElementById('last');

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

function formatKg(value) {
  return Number(value).toFixed(1);
}

function setStatus(message, kind) {
  statusEl.textContent = message;
  statusEl.classList.toggle('is-success', kind === 'success');
  statusEl.classList.toggle('is-error', kind === 'error');
}

function setLoading(loading) {
  submitBtn.disabled = loading;
  submitBtn.classList.toggle('is-loading', loading);
}

function loadLast() {
  try {
    return JSON.parse(localStorage.getItem(LAST_KEY));
  } catch {
    return null;
  }
}

function renderLast() {
  const last = loadLast();
  if (!last) {
    lastEl.textContent = '';
    return;
  }
  const when = new Date(last.recordedAt).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  lastEl.textContent = `上次 ${formatKg(last.weightKg)} kg · ${when}`;
}

// ---------- stepper buttons ----------

document.querySelectorAll('.stepper').forEach((btn) => {
  btn.addEventListener('click', () => {
    const step = Number(btn.dataset.step);
    const current = parseWeight(input.value) ?? loadLast()?.weightKg ?? 60;
    const next = Math.min(MAX_KG, Math.max(MIN_KG, Math.round((current + step) * 10) / 10));
    input.value = formatKg(next);
    setStatus('', null);
  });
});

input.addEventListener('input', () => setStatus('', null));

// ---------- submit ----------

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submitBtn.disabled) return;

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
  setStatus('', null);

  try {
    const res = await fetch('/api/weight', {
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
      LAST_KEY,
      JSON.stringify({ weightKg: data.weightKg, recordedAt: data.recordedAt }),
    );
    renderLast();
    setStatus(
      data.mock
        ? `记好啦 ${formatKg(data.weightKg)} kg（模拟模式：尚未配置 API，未真正写入）`
        : `记好啦！${formatKg(data.weightKg)} kg 已保存`,
      'success',
    );
    input.value = '';
  } catch (err) {
    setStatus('保存失败：网络错误，请稍后再试', 'error');
    console.error(err);
  } finally {
    setLoading(false);
  }
});

renderLast();

// ---------- service worker ----------

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('SW register failed', err));
  });
}
