// Add Food: photo + note + servings → /api/food estimate → a food card of its
// own → "记录" plays a loading + fly-out animation.
// Saving the record is not supported yet (see recordFood below).

const MAX_SIDE = 1280; // resize photos so uploads stay small (~200–400 KB)
const JPEG_QUALITY = 0.82;
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const SERVINGS_STEP = 0.5;
const SERVINGS_MIN = 0.5;
const SERVINGS_MAX = 10;
const RESULT_PAUSE_MS = 1100; // how long the recognised food name shows before the card appears
const SHEET_ANIMATION_MS = 320;
const FLY_OUT_MS = 650;
const COLLAPSE_MS = 280;

const $ = (id) => document.getElementById(id);
const sheet = $('food-sheet');
const form = $('food-form');
const pick = $('photo-pick');
const preview = $('photo-preview');
const resultEl = $('food-result');
const noteInput = $('food-note');
const servingsOut = $('food-servings');
const statusEl = $('food-status');
const submitBtn = $('food-submit');
const list = $('food-list');
const emptyBtn = $('food-empty');
const toastEl = $('toast');
const servingButtons = form.querySelectorAll('[data-servings]');

const state = {
  photo: null, // resized JPEG Blob
  photoUrl: null, // object URL of state.photo, handed over to the card on success
  servings: 1,
  busy: false,
  controller: null,
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const trimNumber = (n) => String(Number(n.toFixed(2)));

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
  setBusy(false);
  setServings(1);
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
}

function setBusy(busy) {
  state.busy = busy;
  form.classList.toggle('is-loading', busy);
  submitBtn.classList.toggle('is-loading', busy);
  submitBtn.disabled = busy || !state.photo;
  noteInput.disabled = busy;
  updateServingButtons();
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
  let blob;
  try {
    blob = await shrinkImage(file);
  } catch (err) {
    console.warn('could not resize photo, sending original', err);
    blob = file.size <= MAX_UPLOAD_BYTES ? file : null;
  }
  if (!blob) {
    setStatus('这张照片打不开，换一张试试', 'error');
    return;
  }

  releasePhoto();
  state.photo = blob;
  state.photoUrl = URL.createObjectURL(blob);
  preview.src = state.photoUrl;
  pick.classList.add('has-photo');
  showResult('', null);
  submitBtn.disabled = false;
}

async function shrinkImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('image decode failed'));
      image.src = url;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    if (!blob) throw new Error('image encode failed');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- servings ----------

function setServings(value) {
  const rounded = Math.round(value / SERVINGS_STEP) * SERVINGS_STEP;
  state.servings = Math.min(SERVINGS_MAX, Math.max(SERVINGS_MIN, rounded));
  servingsOut.textContent = trimNumber(state.servings);
  updateServingButtons();
}

function updateServingButtons() {
  servingButtons.forEach((btn) => {
    const step = Number(btn.dataset.servings);
    const atLimit = step < 0 ? state.servings <= SERVINGS_MIN : state.servings >= SERVINGS_MAX;
    btn.disabled = state.busy || atLimit;
  });
}

// ---------- estimate ----------

async function onSubmit(event) {
  event.preventDefault();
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
    const res = await fetch('/api/food', { method: 'POST', body, signal: controller.signal });
    const data = await res.json().catch(() => null);

    if (!res.ok || !data?.ok) {
      showResult('', null);
      setStatus(data?.error || `识别失败（${res.status}）`, 'error');
      setBusy(false);
      return;
    }

    // Show the recognised food name for a moment, then turn it into its own card.
    showResult(data.foodType, 'done');
    await sleep(RESULT_PAUSE_MS);
    if (controller.signal.aborted) return;

    const card = createFoodCard({ ...data, multiplier: state.servings, photoUrl: state.photoUrl });
    state.photo = null;
    state.photoUrl = null; // the card owns the photo URL now
    list.prepend(card);
    updateEmpty();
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

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createFoodCard({ foodType, kcalPerServing, servings, note, multiplier, photoUrl, mock }) {
  const totalServings = servings * multiplier;
  const entry = {
    foodType,
    kcalPerServing,
    servings: totalServings,
    kcal: Math.round(kcalPerServing * totalServings),
    note,
    photoUrl,
  };

  const card = el('article', 'food-card is-new');
  card.addEventListener('animationend', (e) => e.target === card && card.classList.remove('is-new'));

  const photo = el('img', 'food-card__photo');
  photo.src = photoUrl;
  photo.alt = foodType;

  const body = el('div', 'food-card__body');
  const name = el('h3', 'food-card__name', foodType);
  if (mock) name.append(el('span', 'food-card__tag', '模拟'));
  const kcal = el('p', 'food-card__kcal');
  kcal.append(el('strong', '', String(entry.kcal)), el('span', '', ' kcal'));
  const detail = el(
    'p',
    'food-card__detail',
    `单份 ${trimNumber(kcalPerServing)} kcal × ${trimNumber(totalServings)} 份`,
  );
  body.append(name, kcal, detail);
  if (note) body.append(el('p', 'food-card__note', note));

  const close = el('button', 'food-card__close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', `移除 ${foodType}`);
  close.addEventListener('click', () => removeCard(card, entry));

  const record = el('button', 'food-card__record');
  record.type = 'button';
  record.append(el('span', 'submit__text', '记录'), el('span', 'spinner'));
  record.addEventListener('click', () => onRecord(card, entry, record, close));

  card.append(close, photo, body, record);
  return card;
}

async function onRecord(card, entry, recordBtn, closeBtn) {
  if (card.classList.contains('is-recording')) return;
  card.classList.add('is-recording');
  recordBtn.disabled = true;
  closeBtn.disabled = true;
  recordBtn.classList.add('is-loading');

  let result;
  try {
    result = await recordFood(entry);
  } catch (err) {
    console.error(err);
    result = { ok: false };
  }

  if (!result.ok) {
    card.classList.remove('is-recording');
    recordBtn.disabled = false;
    closeBtn.disabled = false;
    recordBtn.classList.remove('is-loading');
    showToast('记录失败，请再试一次');
    return;
  }

  card.classList.remove('is-recording');
  card.classList.add('is-flying');
  await sleep(FLY_OUT_MS);
  await removeCard(card, entry);
  showToast(result.saved ? `已记录 ${entry.kcal} kcal` : '记录功能还没接入，这次没有保存');
}

// Saving a food record is not supported yet: there is no record API.
// For now this only waits so the loading animation can play, and reports
// saved: false. Replace it with a real API call later.
async function recordFood(entry) {
  void entry;
  await sleep(900);
  return { ok: true, saved: false };
}

async function removeCard(card, entry) {
  card.style.height = `${card.offsetHeight}px`;
  void card.offsetHeight; // commit the fixed height before animating to 0
  card.classList.add('is-collapsing');
  card.style.height = '0px';
  await sleep(COLLAPSE_MS);
  card.remove();
  URL.revokeObjectURL(entry.photoUrl);
  updateEmpty();
}

function updateEmpty() {
  emptyBtn.hidden = list.children.length > 0;
}

// ---------- toast ----------

let toastTimer;
function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2600);
}

// ---------- wiring ----------

$('add-food').addEventListener('click', openSheet);
emptyBtn.addEventListener('click', openSheet);
sheet.querySelectorAll('[data-close]').forEach((node) => node.addEventListener('click', closeSheet));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !sheet.hidden) closeSheet();
});
$('food-camera').addEventListener('change', onPhotoChosen);
$('food-library').addEventListener('change', onPhotoChosen);
servingButtons.forEach((btn) =>
  btn.addEventListener('click', () => setServings(state.servings + Number(btn.dataset.servings))),
);
form.addEventListener('submit', onSubmit);
updateEmpty();
