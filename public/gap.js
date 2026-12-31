// "还能吃多少？" — the hungry-cat button in the header opens a sheet with
// today's calorie gap (from /api/calorie-gap, read-only) and the gap after a
// regular workout (+250 kcal). While it loads, chopsticks pick rice and the
// digits spin like a slot machine; then each digit rolls up like an odometer
// to the real number, the gap is shown in bowls of rice, and a bar shows how
// much extra room a workout gives.

import { api } from './user.js';

const RICE_BOWL_KCAL = 230; // one bowl of cooked white rice, about 200 g
const MAX_BOWLS = 8;
const ROW_EM = 1.1; // height of one digit in a rolling strip (matches .odo in styles.css)
const SPIN_SECONDS = [0.62, 0.47, 0.35, 0.26]; // loading: each digit spins at its own speed
const SHEET_ANIMATION_MS = 320;

const $ = (id) => document.getElementById(id);
const sheet = $('gap-sheet');
const loading = $('gap-loading');
const result = $('gap-result');
const errorBox = $('gap-error');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let controller = null;

function openSheet() {
  sheet.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.add('is-open')));
  load();
}

function closeSheet() {
  if (sheet.hidden) return;
  controller?.abort();
  sheet.classList.remove('is-open');
  setTimeout(() => {
    sheet.hidden = true;
  }, SHEET_ANIMATION_MS);
}

function show(state) {
  loading.hidden = state !== 'loading';
  result.hidden = state !== 'result';
  errorBox.hidden = state !== 'error';
  if (state === 'loading') spinDigits($('gap-ticker'));
}

// ---------- rolling digits (odometer) ----------

// a vertical strip of digits 0–9, repeated, that slides up inside one digit window
function digitStrip(length) {
  const strip = document.createElement('span');
  strip.className = 'odo__strip';
  for (let i = 0; i < length; i += 1) {
    const digit = document.createElement('span');
    digit.textContent = String(i % 10);
    strip.append(digit);
  }
  return strip;
}

function digitColumn(strip) {
  const col = document.createElement('span');
  col.className = 'odo__col';
  col.append(strip);
  return col;
}

// loading: four digits spinning endlessly like a slot machine
function spinDigits(node) {
  node.removeAttribute('aria-label');
  if (reducedMotion.matches) {
    node.textContent = '···';
    return;
  }
  const odo = document.createElement('span');
  odo.className = 'odo odo--spin';
  odo.setAttribute('aria-hidden', 'true');
  SPIN_SECONDS.forEach((seconds, i) => {
    const strip = digitStrip(11); // 0–9 plus a trailing 0 so the loop is seamless
    strip.style.setProperty('--d', `${seconds}s`);
    strip.style.animationDelay = `${-i * 0.13}s`;
    odo.append(digitColumn(strip));
  });
  node.replaceChildren(odo);
}

// result: every digit rolls up from 0 and settles on the real number;
// the ones digit spins the most rounds, like a counter climbing
function rollTo(node, value) {
  const digits = String(value).split('');
  node.setAttribute('aria-label', `${value}`);
  const odo = document.createElement('span');
  odo.className = 'odo';
  odo.setAttribute('aria-hidden', 'true');
  const strips = digits.map((ch, i) => {
    const fromRight = digits.length - 1 - i;
    const rounds = reducedMotion.matches ? 0 : 1 + Math.min(fromRight === 0 ? 2 : fromRight === 1 ? 1 : 0, 2);
    const strip = digitStrip(rounds * 10 + 10);
    strip.style.setProperty('--d', `${0.9 + (digits.length - fromRight) * 0.12}s`);
    odo.append(digitColumn(strip));
    return { strip, index: rounds * 10 + Number(ch) };
  });
  node.replaceChildren(odo);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      strips.forEach(({ strip, index }) => {
        strip.style.transform = `translateY(-${index * ROW_EM}em)`;
      });
    }),
  );
}

async function load() {
  controller?.abort();
  controller = new AbortController();
  show('loading');
  try {
    const res = await api('/api/calorie-gap', { cache: 'no-store', signal: controller.signal });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) throw new Error(data?.error || `计算失败（${res.status}）`);
    render(data);
  } catch (err) {
    if (err.name === 'AbortError') return;
    $('gap-error-text').textContent = navigator.onLine ? err.message : '没有网络，联网后再看看';
    show('error');
  }
}

function render({ deficit, withExercise, mock }) {
  // whole kcal only, for both users (the server rounds too)
  const now = Math.max(0, Math.round(Number(deficit) || 0));
  const move = Math.max(0, Math.round(Number(withExercise) || 0));
  const extra = Math.max(0, move - now);

  show('result');

  rollTo($('gap-now'), now);
  rollTo($('gap-move'), move);

  renderBowls(now);
  $('gap-now-hint').textContent = mock
    ? '模拟数据，尚未配置接口'
    : now === 0
      ? '今天的额度用完啦，动一动再吃吧'
      : `约等于 ${trim(bowlsFor(now))} 碗米饭`;

  // the bar: the whole track is the gap after a workout, pink is now, blue is the workout's extra
  const total = Math.max(move, 1);
  $('gap-bar-now').style.width = '0%';
  $('gap-bar-extra').style.width = '0%';
  requestAnimationFrame(() => {
    $('gap-bar-now').style.width = `${(now / total) * 100}%`;
    $('gap-bar-extra').style.width = `${(extra / total) * 100}%`;
  });
}

function bowlsFor(kcal) {
  return Math.round((kcal / RICE_BOWL_KCAL) * 2) / 2; // to the nearest half bowl
}

function renderBowls(kcal) {
  const box = $('gap-bowls');
  box.replaceChildren();
  const bowls = bowlsFor(kcal);
  const shown = Math.min(Math.ceil(bowls), MAX_BOWLS);
  for (let i = 0; i < shown; i += 1) {
    const half = i === Math.floor(bowls) && bowls % 1 !== 0;
    const icon = document.createElement('span');
    icon.className = `gap-bowl${half ? ' gap-bowl--half' : ''}`;
    icon.style.animationDelay = `${0.25 + i * 0.07}s`;
    icon.innerHTML = '<svg viewBox="0 0 24 24"><use href="#bowl" /></svg>';
    box.append(icon);
  }
  if (bowls > MAX_BOWLS) {
    const more = document.createElement('span');
    more.className = 'gap-bowls__more';
    more.textContent = '…';
    box.append(more);
  }
}

const trim = (n) => String(Number(n.toFixed(1)));

$('gap-btn').addEventListener('click', openSheet);
$('gap-retry').addEventListener('click', load);
sheet.querySelectorAll('[data-close]').forEach((node) => node.addEventListener('click', closeSheet));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !sheet.hidden) closeSheet();
});
