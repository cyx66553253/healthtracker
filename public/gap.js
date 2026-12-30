// "还能吃多少？" — the hungry-cat button in the header opens a sheet with
// today's calorie gap (from /api/calorie-gap, read-only) and the gap after a
// regular workout (+250 kcal). Numbers count up, the gap is shown in bowls of
// rice, and a bar shows how much extra room a workout gives.

const RICE_BOWL_KCAL = 230; // one bowl of cooked white rice, about 200 g
const MAX_BOWLS = 8;
const COUNT_MS = 900;
const SHEET_ANIMATION_MS = 320;

const $ = (id) => document.getElementById(id);
const sheet = $('gap-sheet');
const art = $('gap-art');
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
  art.classList.toggle('is-thinking', state === 'loading');
}

async function load() {
  controller?.abort();
  controller = new AbortController();
  show('loading');
  try {
    const res = await fetch('/api/calorie-gap', { cache: 'no-store', signal: controller.signal });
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
  const now = Math.max(0, Math.round(deficit));
  const move = Math.max(0, Math.round(withExercise));
  const extra = Math.max(0, move - now);

  art.classList.toggle('is-empty', now === 0); // an empty bowl when nothing is left
  show('result');

  countUp($('gap-now'), now);
  countUp($('gap-move'), move);
  $('gap-plus').textContent = `+${extra}`;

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

function countUp(node, to) {
  if (reducedMotion.matches || to === 0) {
    node.textContent = String(to);
    return;
  }
  const start = performance.now();
  const tick = (t) => {
    const p = Math.min(1, (t - start) / COUNT_MS);
    const eased = 1 - (1 - p) ** 3;
    node.textContent = String(Math.round(to * eased));
    if (p < 1) requestAnimationFrame(tick);
  };
  node.textContent = '0';
  requestAnimationFrame(tick);
}

const trim = (n) => String(Number(n.toFixed(1)));

$('gap-btn').addEventListener('click', openSheet);
$('gap-retry').addEventListener('click', load);
sheet.querySelectorAll('[data-close]').forEach((node) => node.addEventListener('click', closeSheet));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !sheet.hidden) closeSheet();
});
