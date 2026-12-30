// Exercise cards, like food cards:
//   1. "添加运动" → pick 跑步机 (incline run) or 哑铃弯举 → the exercise gets
//      its own card under the buttons, shown with its illustration.
//   2. After the workout, confirm the minutes / sets on the card, then "记录".
//
// The sheet keeps ONE value per exercise per day and /api/exercise overwrites
// it, so cards add up on this phone: the app sends today's running total
// (what this phone already recorded today + this card). Writes are queued, so
// the total is always computed after the previous write has landed, and
// resending the same total after an unknown result is harmless.

import { toast } from './toast.js';
import { FLY_OUT_MS, sleep, newId, el, insertCard, collapseCard, enqueueWrite } from './cards.js';
import { createLoader } from './loaders.js';

const STORE_KEY = 'ht:pendingExercises';
const TOTALS_KEY = 'ht:exerciseTotals';
const SHEET_ANIMATION_MS = 320;

const TYPES = {
  // kcalPerUnit: rough burn estimate shown on the card (跑步机 ≈ 6 kcal per minute, 哑铃弯举 ≈ 4.5 kcal per set)
  跑步机: { art: 'art-treadmill', loader: 'treadmill', tag: '有氧运动', kcalPerUnit: 6, unit: '分钟', label: '时长', min: 10, step: 5, max: 120, initial: 30 },
  哑铃弯举: { art: 'art-curl', loader: 'curl', tag: '重量训练', kcalPerUnit: 4.5, unit: '组', unitNote: '（每组双手12次）', label: '组数', min: 3, step: 3, max: 60, initial: 6 },
};

const $ = (id) => document.getElementById(id);
const sheet = $('exercise-sheet');
const form = $('exercise-form');
const list = $('food-list');

// ---------- pending exercise cards (persisted) ----------

let exercises = loadExercises(); // newest first

function loadExercises() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    return Array.isArray(saved)
      ? saved.filter((x) => x && x.id && TYPES[x.exercise] && Number.isFinite(x.amount))
      : [];
  } catch {
    return [];
  }
}

function saveExercises() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(exercises));
  } catch (err) {
    console.warn('could not save exercise cards', err);
  }
}

function forgetExercise(id) {
  exercises = exercises.filter((x) => x.id !== id);
  saveExercises();
}

// ---------- today's totals recorded from this phone ----------

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function loadTotals() {
  try {
    const saved = JSON.parse(localStorage.getItem(TOTALS_KEY));
    return saved && saved.date === todayKey() && saved.totals ? saved.totals : {};
  } catch {
    return {};
  }
}

function recordedToday(exercise) {
  return Number(loadTotals()[exercise]) || 0;
}

function setRecordedToday(exercise, total) {
  const totals = loadTotals();
  totals[exercise] = total;
  localStorage.setItem(TOTALS_KEY, JSON.stringify({ date: todayKey(), totals }));
}

// ---------- sheet ----------

function openSheet() {
  sheet.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.add('is-open')));
}

function closeSheet() {
  if (sheet.hidden) return;
  sheet.classList.remove('is-open');
  setTimeout(() => {
    sheet.hidden = true;
  }, SHEET_ANIMATION_MS);
}

function onCreate(event) {
  event.preventDefault();
  const exercise = form.elements.exercise.value;
  const type = TYPES[exercise];
  if (!type) return;

  const item = { id: newId(), exercise, amount: type.initial, createdAt: new Date().toISOString() };
  exercises.unshift(item);
  saveExercises();
  const card = createExerciseCard(item, { animate: true });
  insertCard(list, card);
  closeSheet();
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// ---------- exercise card ----------

function createExerciseCard(item, { animate = false } = {}) {
  const type = TYPES[item.exercise];
  const card = el('article', `food-card food-card--exercise${animate ? ' is-new' : ''}`);
  card.dataset.created = item.createdAt;
  card.addEventListener('animationend', (e) => e.target === card && card.classList.remove('is-new'));

  const art = el('div', 'food-card__photo food-card__photo--art');
  art.innerHTML = `<svg viewBox="0 0 120 96" aria-hidden="true"><use href="#${type.art}" /></svg>`;

  const body = el('div', 'food-card__body');
  const name = el('h3', 'food-card__name', item.exercise);
  const value = el('p', 'food-card__kcal');
  const valueNum = el('strong');
  value.append(valueNum, el('span', '', ` ${type.unit}`));
  if (type.unitNote) value.append(el('span', 'food-card__unit-note', type.unitNote));
  const meta = el('p', 'food-card__meta');
  const estimate = el('span');
  meta.append(el('span', 'food-card__meal food-card__meal--exercise', type.tag), estimate);
  body.append(name, value, meta);

  const row = el('div', 'food-card__servings');
  const stepper = el('div', 'mini-stepper');
  const minus = el('button', '', '−');
  const plus = el('button', '', '+');
  const out = el('output');
  minus.type = 'button';
  plus.type = 'button';
  minus.setAttribute('aria-label', `减少 ${type.step} ${type.unit}`);
  plus.setAttribute('aria-label', `增加 ${type.step} ${type.unit}`);
  stepper.append(minus, out, plus);
  row.append(el('span', 'food-card__servings-label', type.label), stepper);

  const render = () => {
    valueNum.textContent = String(item.amount);
    out.textContent = String(item.amount);
    minus.disabled = item.amount <= type.min;
    plus.disabled = item.amount >= type.max;
    // one decimal at most: 3 组 × 4.5 → 约 13.5 kcal, 4 组 → 约 18 kcal
    estimate.textContent = type.kcalPerUnit ? `约 ${Math.round(item.amount * type.kcalPerUnit * 10) / 10} kcal` : '';
  };
  const step = (direction) => {
    // snap to the step grid, so an older card at 4 组 goes to 6 or 3
    const marks = item.amount / type.step;
    const next = (direction > 0 ? Math.floor(marks + 1e-9) + 1 : Math.ceil(marks - 1e-9) - 1) * type.step;
    item.amount = Math.min(type.max, Math.max(type.min, next));
    render();
    saveExercises();
  };
  minus.addEventListener('click', () => step(-1));
  plus.addEventListener('click', () => step(1));
  render();

  const close = el('button', 'food-card__close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', `删除 ${item.exercise}`);
  close.addEventListener('click', async () => {
    await collapseCard(card);
    forgetExercise(item.id);
  });

  const record = el('button', 'food-card__record');
  record.type = 'button';
  record.append(el('span', 'submit__text', '记录'), createLoader(type.loader));
  record.addEventListener('click', () => onRecord(card, item, [record, close, minus, plus]));

  card.append(close, art, body, row, record);
  return card;
}

async function onRecord(card, item, controls) {
  if (card.classList.contains('is-recording')) return;
  if (!navigator.onLine) {
    toast.error('没有网络', '联网后再记录');
    return;
  }

  const [recordBtn] = controls;
  const type = TYPES[item.exercise];
  card.classList.add('is-recording');
  controls.forEach((c) => (c.disabled = true));
  recordBtn.classList.add('is-loading');

  let result;
  try {
    result = await enqueueWrite(async () => {
      // computed inside the queue, after any earlier exercise write has landed
      const total = recordedToday(item.exercise) + item.amount;
      const res = await sendExercise(item.exercise, total);
      if (res.ok) setRecordedToday(item.exercise, total);
      return { ...res, total };
    });
  } catch (err) {
    console.error(err);
    result = { ok: false, unknown: true, error: '网络中断了，可以直接再点一次（会写成同样的总量，不会重复）' };
  }

  if (!result.ok) {
    card.classList.remove('is-recording');
    recordBtn.classList.remove('is-loading');
    controls.forEach((c) => (c.disabled = false));
    // a card at its min/max keeps that stepper button disabled
    controls[2].disabled = item.amount <= TYPES[item.exercise].min;
    controls[3].disabled = item.amount >= TYPES[item.exercise].max;
    if (result.unknown) toast.error('没有收到确认', result.error, { duration: 4500 });
    else toast.error('记录失败', result.error || '请稍后再试', { duration: 3500 });
    return;
  }

  card.classList.remove('is-recording');
  card.classList.add('is-flying');
  await sleep(FLY_OUT_MS);
  await collapseCard(card);
  forgetExercise(item.id);

  const detail = `${item.exercise} +${item.amount} ${type.unit} · 今天共 ${result.total} ${type.unit}`;
  if (result.mock) toast.info('模拟记录', `${detail}，未真正写入`);
  else toast.success('记录成功', detail);
}

async function sendExercise(exercise, amount) {
  const res = await fetch('/api/exercise', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ exercise, amount }),
  });
  const data = await res.json().catch(() => null);
  if (!data) return { ok: false, unknown: res.status >= 500, error: `记录失败（${res.status}）` };
  return data;
}

// ---------- wiring ----------

$('add-exercise').addEventListener('click', openSheet);
sheet.querySelectorAll('[data-close]').forEach((node) => node.addEventListener('click', closeSheet));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !sheet.hidden) closeSheet();
});
form.addEventListener('submit', onCreate);

exercises.forEach((item) => insertCard(list, createExerciseCard(item)));
