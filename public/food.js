// Food cards for a meal:
//   1. "添加食物" → photo + meal category (Bro: 早餐/午餐/其他, Baby:
//      早餐/午餐/晚餐/零食, preset from the
//      time, changeable) + optional note → /api/food estimate → the food
//      name shows, then the food gets its own card under the button.
//      "我忘了拍照" instead: type the meal's kcal (the category is still
//      preset, no note) and it gets the same kind of card, with a fixed picture.
//   2. Cards wait (and survive app reloads) until the meal is over.
//   3. On each card, confirm the servings, then "记录" adds the card's kcal
//      to today's total for its category via /api/food-record; the card
//      shimmers while saving and flies out once the sheet confirms it.

import { toast } from './toast.js';
import { FLY_OUT_MS, sleep, trimNumber, newId, el, insertCard, collapseCard, enqueueWrite } from './cards.js';
import { createLoader } from './loaders.js';
import { api, currentUser, userKey } from './user.js';

const MAX_SIDE = 1280; // uploaded photo, ~200–400 KB
const THUMB_SIDE = 240; // card thumbnail kept in localStorage, ~15–25 KB
const JPEG_QUALITY = 0.82;
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const SERVINGS_STEP = 0.5;
const SERVINGS_MIN = 0.5;
const SERVINGS_MAX = 20;
const STORE_KEY = 'ht:pendingFoods';
const RESULT_PAUSE_MS = 1100; // how long the recognised food name shows before the card appears
const SHEET_ANIMATION_MS = 320;
// Each user's record workflow has its own meal columns.
const MANUAL_NAME = '手动记录';
const MANUAL_MAX_KCAL = 5000;

const MEALS_BY_USER = {
  bro: ['早餐', '午餐', '其他'], // first tab: L / M / N
  baby: ['早餐', '午餐', '晚餐', '零食'], // "Baby" tab: J / K / L / M
};
const meals = () => MEALS_BY_USER[currentUser()];
// tag colours by meal, the same for both users
const MEAL_TONE = { 早餐: 'breakfast', 午餐: 'lunch', 晚餐: 'dinner', 零食: 'extra', 其他: 'extra' };

// Default meal category by local time.
//   Bro:  6:00–10:59 早餐, 11:00–14:59 午餐, otherwise 其他.
//   Baby: 6:00–10:59 早餐, 11:00–14:59 午餐, 17:00–20:59 晚餐, otherwise 零食.
export function mealForTime(date = new Date(), user = currentUser()) {
  const hour = date.getHours();
  if (hour >= 6 && hour < 11) return '早餐';
  if (hour >= 11 && hour < 15) return '午餐';
  if (user === 'baby') return hour >= 17 && hour < 21 ? '晚餐' : '零食';
  return '其他';
}

const $ = (id) => document.getElementById(id);
const sheet = $('food-sheet');
const form = $('food-form');
const pick = $('photo-pick');
const preview = $('photo-preview');
const resultEl = $('food-result');
const noteInput = $('food-note');
const statusEl = $('food-status');
const submitBtn = $('food-submit');
const list = $('food-list');
const mealBox = $('meal-options');
const mealInputs = () => [...mealBox.querySelectorAll('input[name="meal"]')];

// the meal buttons for whoever is using the app
function renderMeals() {
  const options = meals();
  mealBox.style.setProperty('--n', options.length);
  mealBox.replaceChildren(
    ...options.map((meal) => {
      const label = el('label', 'segmented__option');
      const input = el('input', 'visually-hidden');
      input.type = 'radio';
      input.name = 'meal';
      input.value = meal;
      label.append(input, el('span', '', meal));
      return label;
    }),
  );
}

const manualBox = $('manual-kcal');
const manualInput = $('manual-kcal-input');
const noteBlock = $('food-note-block');
const submitText = submitBtn.querySelector('.submit__text');

const state = {
  mode: 'photo', // 'photo' | 'manual' ("我忘了拍照")
  photo: null, // resized JPEG Blob for upload
  photoUrl: null, // object URL for the sheet preview
  thumb: null, // small JPEG data URL for the card
  busy: false,
  controller: null,
};


// ---------- pending food cards (persisted) ----------

let foods = loadFoods(); // newest first

function loadFoods() {
  try {
    const saved = JSON.parse(localStorage.getItem(userKey(STORE_KEY)));
    return Array.isArray(saved)
      ? saved.filter((f) => f && f.id && f.foodType && Number.isFinite(f.kcalPerServing))
      : [];
  } catch {
    return [];
  }
}

function saveFoods() {
  try {
    localStorage.setItem(userKey(STORE_KEY), JSON.stringify(foods));
  } catch (err) {
    console.warn('could not save food cards', err);
    toast.error('存储空间不足', '这张卡片关掉 App 后可能会丢失');
  }
}

function forgetFood(id) {
  foods = foods.filter((f) => f.id !== id);
  saveFoods();
}

// ---------- sheet ----------

function openSheet() {
  resetSheet();
  sheet.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.add('is-open')));
}

function closeSheet() {
  if (sheet.hidden) return;
  state.controller?.abort();
  sheet.classList.remove('is-open');
  setTimeout(() => {
    sheet.hidden = true;
    releasePhoto();
  }, SHEET_ANIMATION_MS);
}

function resetSheet() {
  releasePhoto();
  renderMeals();
  manualInput.value = '';
  setMode('photo');
  setBusy(false);
  setMeal(mealForTime());
  noteInput.value = '';
  setStatus('', null);
  showResult('', null);
  preview.removeAttribute('src');
  pick.classList.remove('has-photo');
  submitBtn.disabled = true;
}

function releasePhoto() {
  if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
  state.photo = null;
  state.photoUrl = null;
  state.thumb = null;
}

// photo: snap or pick a photo, then 开始识别
// manual: "我忘了拍照" — type the kcal, then 记录食物 makes its card (no note needed)
function setMode(mode) {
  state.mode = mode;
  const manual = mode === 'manual';
  pick.hidden = manual;
  form.querySelector('.photo-actions').hidden = manual;
  manualBox.hidden = !manual;
  noteBlock.hidden = manual;
  submitText.textContent = manual ? '记录食物' : '开始识别';
  setStatus('', null);
  updateSubmit();
}

function manualKcal() {
  const n = Number.parseInt(manualInput.value, 10);
  return Number.isFinite(n) && n >= 1 && n <= MANUAL_MAX_KCAL ? n : null;
}

function updateSubmit() {
  submitBtn.disabled = state.busy || (state.mode === 'manual' ? !manualKcal() : !state.photo);
}

function setBusy(busy) {
  state.busy = busy;
  form.classList.toggle('is-loading', busy);
  submitBtn.classList.toggle('is-loading', busy);
  updateSubmit();
  noteInput.disabled = busy;
  mealInputs().forEach((input) => (input.disabled = busy));
}

function setMeal(meal) {
  mealInputs().forEach((input) => (input.checked = input.value === meal));
}

function selectedMeal() {
  return mealInputs().find((input) => input.checked)?.value ?? mealForTime();
}

function setStatus(message, kind) {
  statusEl.textContent = message;
  statusEl.classList.toggle('is-error', kind === 'error');
}

function showResult(text, kind) {
  resultEl.textContent = text;
  pick.classList.toggle('is-pending', kind === 'pending');
  pick.classList.toggle('has-result', kind === 'done');
}

// ---------- photo ----------

async function onPhotoChosen(event) {
  const file = event.target.files?.[0];
  event.target.value = ''; // let the same photo be picked again
  if (!file || state.busy) return;

  setStatus('', null);
  let photo;
  let thumb = null;
  try {
    const img = await loadImage(file);
    photo = await toJpegBlob(drawScaled(img, MAX_SIDE));
    thumb = drawScaled(img, THUMB_SIDE).toDataURL('image/jpeg', 0.8);
  } catch (err) {
    console.warn('could not resize photo, sending original', err);
    photo = file.size <= MAX_UPLOAD_BYTES ? file : null;
  }
  if (!photo) {
    setStatus('这张照片打不开，换一张试试', 'error');
    return;
  }

  releasePhoto();
  state.photo = photo;
  state.photoUrl = URL.createObjectURL(photo);
  state.thumb = thumb;
  preview.src = state.photoUrl;
  pick.classList.add('has-photo');
  showResult('', null);
  submitBtn.disabled = false;
}

async function loadImage(file) {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('image decode failed'));
      image.src = url;
    });
  } finally {
    // the decoded image stays usable for drawing after the URL is revoked
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function drawScaled(img, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas;
}

async function toJpegBlob(canvas) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
  if (!blob) throw new Error('image encode failed');
  return blob;
}

// ---------- estimate ----------

// "我忘了拍照": a card from the typed kcal, no estimate needed
function createManualFood() {
  const kcal = manualKcal();
  if (!kcal) {
    setStatus(`请输入 1–${MANUAL_MAX_KCAL} 之间的整数`, 'error');
    manualInput.focus();
    return;
  }
  manualInput.blur();
  const food = {
    id: newId(),
    foodType: MANUAL_NAME,
    meal: selectedMeal(),
    kcalPerServing: kcal,
    servings: 1,
    note: '',
    thumb: '',
    manual: true,
    createdAt: new Date().toISOString(),
  };
  foods.unshift(food);
  saveFoods();
  const card = createFoodCard(food, { animate: true });
  insertCard(list, card);
  closeSheet();
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function onSubmit(event) {
  event.preventDefault();
  if (state.mode === 'manual') {
    if (!state.busy) createManualFood();
    return;
  }
  if (state.busy || !state.photo) return;
  if (!navigator.onLine) {
    setStatus('当前没有网络，请联网后再试', 'error');
    return;
  }

  noteInput.blur();
  setStatus('', null);
  setBusy(true);
  showResult('正在识别…', 'pending');

  const controller = new AbortController();
  state.controller = controller;
  const body = new FormData();
  body.append('food_photo', state.photo, 'food.jpg');
  const note = noteInput.value.trim();
  if (note) body.append('note', note);

  try {
    const res = await api('/api/food', { method: 'POST', body, signal: controller.signal });
    const data = await res.json().catch(() => null);

    if (!res.ok || !data?.ok) {
      showResult('', null);
      setStatus(data?.error || `识别失败（${res.status}）`, 'error');
      setBusy(false);
      return;
    }

    // Show the recognised food name for a moment, then give it its own card.
    showResult(data.foodType, 'done');
    await sleep(RESULT_PAUSE_MS);
    if (controller.signal.aborted) return;

    const food = {
      id: newId(),
      foodType: data.foodType,
      meal: selectedMeal(),
      kcalPerServing: data.kcalPerServing,
      servings: data.servings,
      note: data.note || '',
      thumb: state.thumb || '',
      createdAt: new Date().toISOString(),
      mock: Boolean(data.mock),
    };
    foods.unshift(food);
    saveFoods();
    const card = createFoodCard(food, { animate: true });
    insertCard(list, card);
    closeSheet();
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (err) {
    if (err.name === 'AbortError') return;
    console.error(err);
    showResult('', null);
    setStatus('网络出错了，请稍后再试', 'error');
    setBusy(false);
  } finally {
    if (state.controller === controller) state.controller = null;
  }
}

// ---------- food card ----------

function nextServings(current, direction) {
  const steps = current / SERVINGS_STEP;
  const snapped = direction > 0 ? Math.floor(steps + 1e-9) + 1 : Math.ceil(steps - 1e-9) - 1;
  return Math.min(SERVINGS_MAX, Math.max(SERVINGS_MIN, snapped * SERVINGS_STEP));
}

function createFoodCard(food, { animate = false } = {}) {
  const card = el('article', animate ? 'food-card is-new' : 'food-card');
  card.dataset.created = food.createdAt;
  card.addEventListener('animationend', (e) => e.target === card && card.classList.remove('is-new'));

  let photo;
  if (food.manual) {
    // typed in by hand: the same fixed little picture every time
    photo = el('div', 'food-card__photo food-card__photo--manual');
    photo.innerHTML = '<svg viewBox="0 0 64 64" aria-hidden="true"><use href="#manual-meal" /></svg>';
  } else if (food.thumb) {
    photo = el('img', 'food-card__photo');
    photo.src = food.thumb;
    photo.alt = food.foodType;
  } else {
    // no thumbnail (the photo could not be resized): show a camera icon instead
    photo = el('div', 'food-card__photo food-card__photo--empty');
    photo.innerHTML = '<svg aria-hidden="true"><use href="#camera" /></svg>';
  }

  const body = el('div', 'food-card__body');
  const name = el('h3', 'food-card__name', food.foodType);
  if (food.mock) name.append(el('span', 'food-card__tag', '模拟'));
  const kcal = el('p', 'food-card__kcal');
  const kcalValue = el('strong');
  kcal.append(kcalValue, el('span', '', ' kcal'));
  // cards saved before categories existed get one from the time they were added
  const meal = meals().includes(food.meal) ? food.meal : mealForTime(new Date(food.createdAt));
  const meta = el('p', 'food-card__meta');
  meta.append(
    el('span', `food-card__meal food-card__meal--${MEAL_TONE[meal]}`, meal),
    `每份 ${trimNumber(food.kcalPerServing)} kcal`,
  );
  body.append(name, kcal, meta);
  if (food.note) body.append(el('p', 'food-card__note', food.note));

  const servingsRow = el('div', 'food-card__servings');
  const servingsLabel = el('span', 'food-card__servings-label', '份数');
  const stepper = el('div', 'mini-stepper');
  const minus = el('button', '', '−');
  const plus = el('button', '', '+');
  const servingsValue = el('output');
  minus.type = 'button';
  plus.type = 'button';
  minus.setAttribute('aria-label', '减少份数');
  plus.setAttribute('aria-label', '增加份数');
  stepper.append(minus, servingsValue, plus);
  servingsRow.append(servingsLabel, stepper);

  const render = () => {
    kcalValue.textContent = String(Math.round(food.kcalPerServing * food.servings));
    servingsValue.textContent = trimNumber(food.servings);
    minus.disabled = food.servings <= SERVINGS_MIN;
    plus.disabled = food.servings >= SERVINGS_MAX;
  };
  const step = (direction) => {
    food.servings = nextServings(food.servings, direction);
    render();
    saveFoods();
  };
  minus.addEventListener('click', () => step(-1));
  plus.addEventListener('click', () => step(1));
  render();

  const close = el('button', 'food-card__close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', `删除 ${food.foodType}`);
  close.addEventListener('click', async () => {
    await collapseCard(card);
    forgetFood(food.id);
  });

  const record = el('button', 'food-card__record');
  record.type = 'button';
  record.append(el('span', 'submit__text', '记录'), createLoader('food'));
  record.addEventListener('click', () => onRecord(card, food, meal, [record, close, minus, plus]));

  card.append(close, photo, body, servingsRow, record);
  return card;
}

async function onRecord(card, food, meal, controls) {
  if (card.classList.contains('is-recording')) return;
  if (!navigator.onLine) {
    toast.error('没有网络', '联网后再记录');
    return;
  }

  const [recordBtn] = controls;
  card.classList.add('is-recording');
  controls.forEach((c) => (c.disabled = true));
  recordBtn.classList.add('is-loading');

  const calories = Math.round(food.kcalPerServing * food.servings);
  let result;
  try {
    result = await enqueueWrite(() => recordFood({ calories, category: meal }));
  } catch (err) {
    // The request may have reached the sheet before the connection dropped.
    console.error(err);
    result = { ok: false, unknown: true, error: '网络中断了，可能已经记上了，请先看一下表格，再决定要不要重试' };
  }

  if (!result.ok) {
    card.classList.remove('is-recording');
    recordBtn.classList.remove('is-loading');
    controls.forEach((c) => (c.disabled = false));
    // The sheet adds rather than overwrites, so an unknown result must not be retried blindly.
    if (result.unknown) toast.error('没有收到确认', result.error, { duration: 5000 });
    else toast.error('记录失败', result.error || '请稍后再试', { duration: 3500 });
    return;
  }

  card.classList.remove('is-recording');
  card.classList.add('is-flying');
  await sleep(FLY_OUT_MS);
  await collapseCard(card);
  forgetFood(food.id);
  // Bro's "其他" is the sheet's extra-intake column, so the toast calls it 额外摄入.
  const label = meal === '其他' ? '额外摄入' : meal;
  if (result.mock) {
    toast.info('模拟记录', `${label} +${calories} kcal，未真正写入`);
  } else {
    const total = result.newValue != null ? ` · 共 ${trimNumber(result.newValue)} kcal` : '';
    toast.success('记录成功', `${label} +${calories} kcal${total}`);
  }
}

// Adds the calories to today's total for the category (the current user's meals).
// Never retried automatically: the sheet adds, so a retry could count twice.
async function recordFood({ calories, category }) {
  const res = await api('/api/food-record', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ calories, category }),
  });
  const data = await res.json().catch(() => null);
  if (!data) {
    return { ok: false, unknown: res.status >= 500, error: `记录失败（${res.status}）` };
  }
  return data;
}

// ---------- wiring ----------

$('add-food').addEventListener('click', openSheet);
sheet.querySelectorAll('[data-close]').forEach((node) => node.addEventListener('click', closeSheet));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !sheet.hidden) closeSheet();
});
$('food-camera').addEventListener('change', onPhotoChosen);
$('food-manual').addEventListener('click', () => {
  releasePhoto();
  preview.removeAttribute('src');
  pick.classList.remove('has-photo');
  showResult('', null);
  setMode('manual');
  manualInput.focus();
});
$('food-photo-mode').addEventListener('click', () => setMode('photo'));
manualInput.addEventListener('input', () => {
  const digits = manualInput.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 4);
  if (digits !== manualInput.value) manualInput.value = digits;
  setStatus('', null);
  updateSubmit();
});
$('food-library').addEventListener('change', onPhotoChosen);
form.addEventListener('submit', onSubmit);

foods.forEach((food) => insertCard(list, createFoodCard(food)));

// another user: swap in their waiting food cards
window.addEventListener('userchange', () => {
  list.querySelectorAll('.food-card:not(.food-card--exercise)').forEach((card) => card.remove());
  foods = loadFoods();
  foods.forEach((food) => insertCard(list, createFoodCard(food)));
});
