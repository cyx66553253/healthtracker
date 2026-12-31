// Exercise cards, like food cards:
//   1. "添加运动" → pick an exercise → it gets its own card under the buttons,
//      shown with its illustration.
//   2. After the workout, confirm the amount on the card, then "记录".
//
// Each user has their own exercises and workflow:
//   Bro  — 跑步机 (minutes) and 哑铃弯举 (sets). "记录" sends exactly the card's
//          value (12 组 → 12, 55 分钟 → 55). His workflow OVERWRITES today's
//          cell, so resending after an unknown result is harmless.
//   Baby — 健身房 (kcal, typed in) and 走路 (minutes; 14 kcal per 5 minutes).
//          The server turns her card into kcal; her workflow ADDS to today's
//          cell, so an unknown result must not be resent blindly.

import { toast } from './toast.js';
import { FLY_OUT_MS, sleep, newId, el, insertCard, collapseCard, enqueueWrite } from './cards.js';
import { createLoader } from './loaders.js';
import { api, currentUser, userKey } from './user.js';

const STORE_KEY = 'ht:pendingExercises';
const SHEET_ANIMATION_MS = 320;
const WALK_KCAL_PER_5_MIN = 14;

// art / img:  an SVG drawing from the sprite, or a picture in public/art (Baby's cats)
// kcalPerUnit: Bro's rough burn estimate shown on the card ("约 …")
// kcalFor:     Baby's exact kcal, the amount her sheet gets ("共 …")
// editable:    the amount can be typed in, not only stepped
// adds:        the workflow adds to today's cell (unknown results are not safe to resend)
const TYPES_BY_USER = {
  bro: {
    跑步机: { art: 'art-treadmill', loader: 'treadmill', tag: '有氧运动', hint: '爬坡跑 · 10 分钟起', kcalPerUnit: 6, unit: '分钟', label: '时长', min: 10, step: 5, max: 120, initial: 30 },
    哑铃弯举: { art: 'art-curl', loader: 'curl', tag: '重量训练', hint: '3 组起', kcalPerUnit: 4.5, unit: '组', unitNote: '（每组双手12次）', label: '组数', min: 3, step: 3, max: 60, initial: 6 },
  },
  baby: {
    健身房: { img: '/art/gym-cat.webp', loader: 'gym', tag: '综合训练', hint: '综合训练', unit: 'kcal', label: '消耗', min: 10, step: 10, max: 2000, initial: 200, editable: true, adds: true },
    走路: { img: '/art/walk-cat.webp', loader: 'walk', tag: '慢走', hint: '10 分钟起', kcalFor: (minutes) => (minutes / 5) * WALK_KCAL_PER_5_MIN, unit: '分钟', label: '时长', min: 10, step: 5, max: 240, initial: 30, adds: true },
  },
};
const types = () => TYPES_BY_USER[currentUser()];

const $ = (id) => document.getElementById(id);
const sheet = $('exercise-sheet');
const form = $('exercise-form');
const typeBox = $('exercise-types');
const list = $('food-list');

// ---------- pending exercise cards (persisted per user) ----------

let exercises = loadExercises(); // newest first

function loadExercises() {
  try {
    const saved = JSON.parse(localStorage.getItem(userKey(STORE_KEY)));
    return Array.isArray(saved)
      ? saved.filter((x) => x && x.id && types()[x.exercise] && Number.isFinite(x.amount))
      : [];
  } catch {
    return [];
  }
}

function saveExercises() {
  try {
    localStorage.setItem(userKey(STORE_KEY), JSON.stringify(exercises));
  } catch (err) {
    console.warn('could not save exercise cards', err);
  }
}

function forgetExercise(id) {
  exercises = exercises.filter((x) => x.id !== id);
  saveExercises();
}

// earlier versions kept a per-day running total here; it is no longer used
localStorage.removeItem('ht:exerciseTotals');

// ---------- sheet ----------

const artFor = (type) =>
  type.img
    ? `<img src="${type.img}" alt="" decoding="async" draggable="false" />`
    : `<svg viewBox="0 0 120 96" aria-hidden="true"><use href="#${type.art}" /></svg>`;

// the exercise choices for whoever is using the app; the first one is preselected
function renderTypes() {
  typeBox.replaceChildren(
    ...Object.entries(types()).map(([name, type], i) => {
      const option = el('label', 'exercise-type');
      const input = el('input', 'visually-hidden');
      input.type = 'radio';
      input.name = 'exercise';
      input.value = name;
      input.checked = i === 0;
      const art = el('span', 'exercise-type__art');
      art.innerHTML = artFor(type);
      option.append(input, art, el('span', 'exercise-type__name', name), el('span', 'exercise-type__hint', type.hint));
      return option;
    }),
  );
}

function openSheet() {
  renderTypes();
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
  const exercise = form.elements.exercise?.value;
  const type = types()[exercise];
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

const kcalText = (n) => String(Math.round(n * 10) / 10);

function createExerciseCard(item, { animate = false } = {}) {
  const type = types()[item.exercise];
  const card = el('article', `food-card food-card--exercise${animate ? ' is-new' : ''}`);
  card.dataset.created = item.createdAt;
  card.addEventListener('animationend', (e) => e.target === card && card.classList.remove('is-new'));

  const art = el('div', 'food-card__photo food-card__photo--art');
  art.innerHTML = artFor(type);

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
  // 健身房 takes a typed number; the others only step
  const out = type.editable ? el('input', 'mini-stepper__input') : el('output');
  if (type.editable) {
    out.type = 'text';
    out.inputMode = 'numeric';
    out.enterKeyHint = 'done';
    out.autocomplete = 'off';
    out.setAttribute('aria-label', `${type.label}（${type.unit}）`);
  }
  minus.type = 'button';
  plus.type = 'button';
  minus.setAttribute('aria-label', `减少 ${type.step} ${type.unit}`);
  plus.setAttribute('aria-label', `增加 ${type.step} ${type.unit}`);
  stepper.append(minus, out, plus);
  row.append(el('span', 'food-card__servings-label', type.label), stepper);

  const render = () => {
    valueNum.textContent = String(item.amount);
    if (type.editable) out.value = String(item.amount);
    else out.textContent = String(item.amount);
    minus.disabled = item.amount <= type.min;
    plus.disabled = item.amount >= type.max;
    // Bro: a rough estimate (3 组 × 4.5 → 约 13.5 kcal); Baby's 走路: the exact kcal recorded
    if (type.kcalFor) estimate.textContent = `共 ${kcalText(type.kcalFor(item.amount))} kcal`;
    else if (type.kcalPerUnit) estimate.textContent = `约 ${kcalText(item.amount * type.kcalPerUnit)} kcal`;
    else estimate.textContent = '';
  };
  const step = (direction) => {
    // snap to the step grid, so an older card at 4 组 (or a typed 237 kcal) goes to the next mark
    const marks = item.amount / type.step;
    const next = (direction > 0 ? Math.floor(marks + 1e-9) + 1 : Math.ceil(marks - 1e-9) - 1) * type.step;
    item.amount = Math.min(type.max, Math.max(type.min, next));
    render();
    saveExercises();
  };
  minus.addEventListener('click', () => step(-1));
  plus.addEventListener('click', () => step(1));
  if (type.editable) {
    const commit = () => {
      const typed = Number.parseInt(String(out.value).replace(/[^\d]/g, ''), 10);
      if (Number.isFinite(typed)) item.amount = Math.min(type.max, Math.max(type.min, typed));
      render();
      saveExercises();
    };
    out.addEventListener('focus', () => out.select());
    out.addEventListener('keydown', (e) => e.key === 'Enter' && out.blur());
    out.addEventListener('change', commit);
    out.addEventListener('blur', commit);
  }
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
  const controls = [record, close, minus, plus];
  if (type.editable) controls.push(out);
  record.addEventListener('click', () => onRecord(card, item, type, controls));

  card.append(close, art, body, row, record);
  return card;
}

async function onRecord(card, item, type, controls) {
  if (card.classList.contains('is-recording')) return;
  if (!navigator.onLine) {
    toast.error('没有网络', '联网后再记录');
    return;
  }

  const [recordBtn, , minus, plus] = controls;
  card.classList.add('is-recording');
  controls.forEach((c) => (c.disabled = true));
  recordBtn.classList.add('is-loading');

  let result;
  try {
    // the card's own value; the server turns Baby's cards into kcal
    result = await enqueueWrite(() => sendExercise(item.exercise, item.amount));
  } catch (err) {
    console.error(err);
    result = {
      ok: false,
      unknown: true,
      error: type.adds
        ? '网络中断了，可能已经记上了，请先看一下表格，再决定要不要重试'
        : '网络中断了，可以直接再点一次（会写成同样的数值，不会重复）',
    };
  }

  if (!result.ok) {
    card.classList.remove('is-recording');
    recordBtn.classList.remove('is-loading');
    controls.forEach((c) => (c.disabled = false));
    // a card at its min/max keeps that stepper button disabled
    minus.disabled = item.amount <= type.min;
    plus.disabled = item.amount >= type.max;
    if (result.unknown) toast.error('没有收到确认', result.error, { duration: 5000 });
    else toast.error('记录失败', result.error || '请稍后再试', { duration: 3500 });
    return;
  }

  card.classList.remove('is-recording');
  card.classList.add('is-flying');
  await sleep(FLY_OUT_MS);
  await collapseCard(card);
  forgetExercise(item.id);

  let detail = `${item.exercise} ${item.amount} ${type.unit}`;
  if (type.kcalFor) detail += ` · ${kcalText(type.kcalFor(item.amount))} kcal`;
  if (result.mock) toast.info('模拟记录', `${detail}，未真正写入`);
  else toast.success('记录成功', detail);
}

async function sendExercise(exercise, amount) {
  const res = await api('/api/exercise', {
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

// another user: swap in their waiting exercise cards
window.addEventListener('userchange', () => {
  list.querySelectorAll('.food-card--exercise').forEach((card) => card.remove());
  exercises = loadExercises();
  exercises.forEach((item) => insertCard(list, createExerciseCard(item)));
});
