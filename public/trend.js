// 体重趋势: the "趋势" pill on the weight card opens a sheet with a line chart of
// every recorded weight (GET /api/weight-trend, read-only).
//
// Cache first: if this phone has the records from last time, they show right
// away and a small "更新中" tag refreshes them quietly in the background.
// With no cache, a wavy line draws itself while paw prints step along it.
//
// The chart follows the app's data-viz rules: one series, a 2px line in a
// deeper rose (#e8506a, >= 3:1 on white) over a ~10% wash, hairline solid grid,
// labels only on today's point and the lowest point, a crosshair + tooltip that
// snaps to the nearest day, and a list of every day as the table view.

import { api, userKey } from './user.js';

const CACHE_KEY = 'ht:weightTrend'; // per user (see user.js)
const LINE = '#e8506a';
const SHEET_ANIMATION_MS = 320;
const SVG_NS = 'http://www.w3.org/2000/svg';
const DAY_MS = 86_400_000;
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

const $ = (id) => document.getElementById(id);
const sheet = $('trend-sheet');
const loadingBox = $('trend-loading');
const body = $('trend-body');
const errorBox = $('trend-error');
const chartBox = $('trend-chart');
const tip = $('trend-tip');
const sync = $('trend-sync');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const state = { records: [], range: '30', controller: null, syncTimer: null };

// ---------- cache ----------

function loadCache() {
  try {
    const saved = JSON.parse(localStorage.getItem(userKey(CACHE_KEY)));
    return Array.isArray(saved?.records) ? saved : null;
  } catch {
    return null;
  }
}

function saveCache(records) {
  try {
    localStorage.setItem(userKey(CACHE_KEY), JSON.stringify({ records, fetchedAt: new Date().toISOString() }));
  } catch {
    // a full phone only loses the cache, not the chart
  }
}

// Called after "记录体重" succeeds, so the next open already shows today's weight.
export function rememberWeight(date, weightKg) {
  const cached = loadCache();
  if (!cached) return;
  const records = cached.records.filter((r) => r.date !== date);
  records.push({ date, weightKg });
  records.sort((a, b) => (a.date < b.date ? -1 : 1));
  localStorage.setItem(userKey(CACHE_KEY), JSON.stringify({ ...cached, records }));
}

// ---------- sheet ----------

function openSheet() {
  sheet.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => sheet.classList.add('is-open')));
  const cached = loadCache();
  if (cached?.records.length) {
    // show the cached chart straight away (the sheet is unhidden, so it can measure its width)
    render(cached.records, { animate: true });
    setSync('syncing');
  } else {
    show('loading');
  }
  refresh(Boolean(cached?.records.length));
}

function closeSheet() {
  if (sheet.hidden) return;
  state.controller?.abort();
  sheet.classList.remove('is-open');
  setTimeout(() => {
    sheet.hidden = true;
  }, SHEET_ANIMATION_MS);
}

function show(view) {
  loadingBox.hidden = view !== 'loading';
  body.hidden = view !== 'body';
  errorBox.hidden = view !== 'error';
}

function setSync(status) {
  clearTimeout(state.syncTimer);
  sync.className = `trend-sync trend-sync--${status}`;
  sync.textContent = { syncing: '更新中', updated: '已是最新', offline: '暂时用上次的数据' }[status] ?? '';
  sync.hidden = !status;
  if (status === 'updated') state.syncTimer = setTimeout(() => (sync.hidden = true), 1600);
}

async function refresh(hasCache) {
  state.controller?.abort();
  const controller = new AbortController();
  state.controller = controller;
  if (!hasCache) show('loading');
  try {
    const res = await api('/api/weight-trend', { cache: 'no-store', signal: controller.signal });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) throw new Error(data?.error || `读取失败（${res.status}）`);

    const changed = JSON.stringify(data.records) !== JSON.stringify(state.records);
    saveCache(data.records);
    if (!hasCache || changed) render(data.records, { animate: !hasCache });
    if (hasCache) setSync('updated');
  } catch (err) {
    if (err.name === 'AbortError') return;
    if (hasCache) {
      setSync('offline'); // keep showing what we have
    } else {
      $('trend-error-text').textContent = navigator.onLine ? err.message : '没有网络，联网后再看看';
      show('error');
    }
  }
}

// ---------- rendering ----------

function render(records, { animate }) {
  state.records = records;
  if (!records.length) {
    $('trend-error-text').textContent = '还没有体重记录，先记一次吧';
    show('error');
    return;
  }
  show('body');
  draw(animate);
}

function inRange(records) {
  if (state.range === 'all') return records;
  const last = Date.parse(records[records.length - 1].date);
  const from = last - (Number(state.range) - 1) * DAY_MS;
  return records.filter((r) => Date.parse(r.date) >= from);
}

const kg = (n) => Number(n).toFixed(2).replace(/0$/, '');
const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const longDate = (iso) => {
  const d = new Date(`${iso}T00:00:00`);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${WEEKDAYS[d.getDay()]}`;
};

function draw(animate) {
  const all = state.records;
  const rows = inRange(all);
  const first = rows[0];
  const last = rows[rows.length - 1];

  // hero: today's (latest) weight and the change across the chosen range
  $('trend-latest').textContent = kg(all[all.length - 1].weightKg);
  const delta = Math.round((last.weightKg - first.weightKg) * 100) / 100;
  const deltaEl = $('trend-delta');
  deltaEl.className = `trend-hero__delta${delta < 0 ? ' is-down' : delta > 0 ? ' is-up' : ''}`;
  // how far back the comparison point is, counted from the latest record
  const daysBack = Math.round((Date.parse(last.date) - Date.parse(first.date)) / DAY_MS);
  const ago = daysBack === 1 ? '昨天' : ` ${daysBack} 天前`;
  deltaEl.textContent = rows.length < 2
    ? '再多记几天就能看出趋势啦'
    : delta < 0
      ? `比${ago}轻了 ${kg(-delta)} kg`
      : delta > 0
        ? `比${ago}重了 ${kg(delta)} kg`
        : `和${ago}一样`;

  $('trend-stats').textContent = `起始 ${kg(first.weightKg)} kg · 现在 ${kg(last.weightKg)} kg`;

  drawChart(rows, animate);
}

function niceStep(span) {
  for (const step of [0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10]) if (span / step <= 5) return step;
  return 20;
}

// Fritsch–Carlson monotone cubic: smooth, but never overshoots a real value
function monotonePath(pts) {
  const n = pts.length;
  if (n === 1) return `M${pts[0][0]},${pts[0][1]}`;
  const dx = [];
  const m = [];
  for (let i = 0; i < n - 1; i += 1) {
    dx[i] = pts[i + 1][0] - pts[i][0];
    m[i] = (pts[i + 1][1] - pts[i][1]) / dx[i];
  }
  const t = [m[0]];
  for (let i = 1; i < n - 1; i += 1) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  t[n - 1] = m[n - 2];
  for (let i = 0; i < n - 1; i += 1) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
    } else {
      const a = t[i] / m[i];
      const b = t[i + 1] / m[i];
      const s = a * a + b * b;
      if (s > 9) {
        const k = 3 / Math.sqrt(s);
        t[i] = k * a * m[i];
        t[i + 1] = k * b * m[i];
      }
    }
  }
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n - 1; i += 1) {
    const h = dx[i] / 3;
    d += `C${pts[i][0] + h},${pts[i][1] + t[i] * h} ${pts[i + 1][0] - h},${pts[i + 1][1] - t[i + 1] * h} ${pts[i + 1][0]},${pts[i + 1][1]}`;
  }
  return d;
}

// Least-squares slope (kg per day) over the days shown; the dashed line starts on the
// first real weight and runs at that slope, so its end is where that pace would be today.
function trendFit(rows) {
  if (rows.length < 3) return null;
  const t0 = Date.parse(rows[0].date);
  const days = rows.map((r) => (Date.parse(r.date) - t0) / DAY_MS);
  const span = days[days.length - 1];
  if (span <= 0) return null;
  const mx = days.reduce((a, b) => a + b, 0) / days.length;
  const my = rows.reduce((a, r) => a + r.weightKg, 0) / rows.length;
  let sxy = 0;
  let sxx = 0;
  days.forEach((d, i) => {
    sxy += (d - mx) * (rows[i].weightKg - my);
    sxx += (d - mx) ** 2;
  });
  const slope = sxy / sxx;
  return { slope, end: rows[0].weightKg + slope * span };
}

function svgEl(tag, attrs = {}, parent) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  parent?.append(node);
  return node;
}

function drawChart(rows, animate) {
  chartBox.querySelector('svg')?.remove();
  hideTip();

  const W = Math.max(260, chartBox.clientWidth || 320);
  const H = 220;
  const P = { l: 40, r: 18, t: 40, b: 28 };
  const plotW = W - P.l - P.r;
  // the line itself sits inset from the grid, so it neither starts on the y axis nor ends on the edge
  const IN = { l: 22, r: 26 };
  const dataL = P.l + IN.l;
  const dataW = plotW - IN.l - IN.r;
  const plotH = H - P.t - P.b;

  const t0 = Date.parse(rows[0].date);
  const t1 = Date.parse(rows[rows.length - 1].date);
  const weights = rows.map((r) => r.weightKg);
  const fit = trendFit(rows);

  // y: a padded, rounded range (weight is not drawn from zero: a 1 kg trend would be a flat line);
  // it also holds the end of the dashed trend, which can land outside the real weights
  let lo = Math.min(...weights, ...(fit ? [fit.end] : []));
  let hi = Math.max(...weights, ...(fit ? [fit.end] : []));
  const pad = Math.max(0.1, (hi - lo) * 0.1);
  lo -= pad;
  hi += pad;
  const step = niceStep(hi - lo);
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const y = (v) => P.t + plotH - ((v - lo) / (hi - lo)) * plotH;

  // x: by date, so a skipped day leaves a gap
  const x = (iso) => (t1 === t0 ? dataL + dataW / 2 : dataL + ((Date.parse(iso) - t0) / (t1 - t0)) * dataW);
  const pts = rows.map((r) => [x(r.date), y(r.weightKg)]);

  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'trend-svg', role: 'img', tabindex: 0,
    'aria-label': `体重趋势折线图，${rows.length} 天，从 ${kg(rows[0].weightKg)} 到 ${kg(rows[rows.length - 1].weightKg)} kg` });
  const defs = svgEl('defs', {}, svg);
  const grad = svgEl('linearGradient', { id: 'trend-wash', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  svgEl('stop', { offset: 0, 'stop-color': LINE, 'stop-opacity': 0.16 }, grad);
  svgEl('stop', { offset: 1, 'stop-color': LINE, 'stop-opacity': 0.02 }, grad);

  // hairline grid + y labels
  const decimals = step < 0.5 ? (step === 0.25 ? 2 : 1) : step < 1 ? 1 : 0;
  for (let v = lo; v <= hi + 1e-9; v += step) {
    const yy = Math.round(y(v)) + 0.5;
    svgEl('line', { x1: P.l, x2: W - P.r, y1: yy, y2: yy, class: 'trend-grid' }, svg);
    svgEl('text', { x: P.l - 8, y: yy + 4, class: 'trend-axis', 'text-anchor': 'end' }, svg).textContent = v.toFixed(decimals);
  }

  // x labels: first, last and up to two in between
  const n = rows.length;
  const picks = n <= 2 ? [...new Set([0, n - 1])] : [...new Set([0, Math.round((n - 1) / 3), Math.round(((n - 1) * 2) / 3), n - 1])];
  picks.forEach((i) => {
    svgEl('text', { x: pts[i][0], y: H - 8, class: 'trend-axis', 'text-anchor': 'middle' }, svg).textContent = md(rows[i].date);
  });

  // area wash and the line
  const line = monotonePath(pts);
  const base = P.t + plotH;
  const area = n > 1 ? svgEl('path', { d: `${line}L${pts[n - 1][0]},${base}L${pts[0][0]},${base}Z`, fill: 'url(#trend-wash)', class: 'trend-area' }, svg) : null;
  // dashed trend: from the first real weight, at the least-squares slope, to the last day
  const fitLine = fit
    ? svgEl('line', { x1: pts[0][0], y1: pts[0][1], x2: pts[n - 1][0], y2: y(fit.end), class: 'trend-fit' }, svg)
    : null;
  const path = svgEl('path', { d: line, class: 'trend-line', stroke: LINE }, svg);

  // a tiny key in the top-left corner names the dashed line and its pace
  if (fit) {
    const key = svgEl('g', { class: 'trend-key', transform: 'translate(6 14)' }, svg);
    svgEl('line', { x1: 0, x2: 16, y1: -4, y2: -4, class: 'trend-fit' }, key);
    const week = Math.round(fit.slope * 7 * 10) / 10;
    svgEl('text', { x: 22, y: 0, class: 'trend-axis' }, key).textContent =
      week === 0 ? '趋势 每周基本持平' : `趋势 每周 ${week < 0 ? '−' : '+'}${Math.abs(week).toFixed(1)} kg`;
  }

  // the lowest day gets a small label (unless it is today)
  const minIdx = rows.reduce((best, r, i) => (r.weightKg < rows[best].weightKg ? i : best), 0);
  if (minIdx !== n - 1 && n > 2) {
    svgEl('circle', { cx: pts[minIdx][0], cy: pts[minIdx][1], r: 4, class: 'trend-dot' }, svg);
    const label = svgEl('text', { x: pts[minIdx][0], y: pts[minIdx][1] + 18, class: 'trend-note', 'text-anchor': 'middle' }, svg);
    label.textContent = `最低 ${kg(rows[minIdx].weightKg)}`;
  }

  // today: a ringed end-dot with a little paw badge carrying the value
  const [lx, ly] = pts[n - 1];
  svgEl('circle', { cx: lx, cy: ly, r: 6, class: 'trend-end' }, svg);
  const badgeW = 58;
  const bx = Math.min(Math.max(lx - badgeW / 2, 2), W - badgeW - 2);
  const badge = svgEl('g', { class: 'trend-badge', transform: `translate(${bx} ${Math.max(ly - 36, 2)})` }, svg);
  svgEl('rect', { width: badgeW, height: 24, rx: 12, class: 'trend-badge__bg' }, badge);
  svgEl('use', { href: '#paw', x: 7, y: 5, width: 14, height: 14, class: 'trend-badge__paw' }, badge);
  svgEl('text', { x: 24, y: 16.5, class: 'trend-badge__text' }, badge).textContent = kg(rows[n - 1].weightKg);

  // crosshair + focus dot, driven by the pointer or the arrow keys
  const cross = svgEl('line', { y1: P.t - 6, y2: base, class: 'trend-cross', visibility: 'hidden' }, svg);
  const focus = svgEl('circle', { r: 5, class: 'trend-focus', visibility: 'hidden' }, svg);
  const hit = svgEl('rect', { x: P.l - 12, y: 0, width: plotW + 24, height: H, class: 'trend-hit' }, svg);

  let active = -1;
  const pick = (i) => {
    active = Math.max(0, Math.min(n - 1, i));
    const [px, py] = pts[active];
    cross.setAttribute('x1', px);
    cross.setAttribute('x2', px);
    cross.setAttribute('visibility', 'visible');
    focus.setAttribute('cx', px);
    focus.setAttribute('cy', py);
    focus.setAttribute('visibility', 'visible');
    showTip(rows, active, px, py, W);
  };
  const nearest = (clientX) => {
    const box = svg.getBoundingClientRect();
    const sx = ((clientX - box.left) / box.width) * W;
    let best = 0;
    pts.forEach((p, i) => {
      if (Math.abs(p[0] - sx) < Math.abs(pts[best][0] - sx)) best = i;
    });
    return best;
  };
  hit.addEventListener('pointerdown', (e) => pick(nearest(e.clientX)));
  hit.addEventListener('pointermove', (e) => pick(nearest(e.clientX)));
  hit.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') {
      cross.setAttribute('visibility', 'hidden');
      focus.setAttribute('visibility', 'hidden');
      hideTip();
    }
  });
  svg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') pick(active < 0 ? n - 1 : active - 1);
    else if (e.key === 'ArrowRight') pick(active < 0 ? n - 1 : active + 1);
    else return;
    e.preventDefault();
  });

  chartBox.prepend(svg);

  // draw the line in from the left, then fade in the wash and pop the badge
  if (animate && !reducedMotion.matches && n > 1) {
    const len = path.getTotalLength();
    path.style.strokeDasharray = `${len}`;
    path.style.strokeDashoffset = `${len}`;
    area?.classList.add('is-hidden');
    fitLine?.classList.add('is-hidden');
    badge.classList.add('is-hidden');
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        path.classList.add('is-drawing');
        path.style.strokeDashoffset = '0';
        area?.classList.remove('is-hidden');
        fitLine?.classList.remove('is-hidden');
        setTimeout(() => badge.classList.remove('is-hidden'), 650);
      }),
    );
  }
}

function showTip(rows, i, px, py, W) {
  const r = rows[i];
  const prev = rows[i - 1];
  tip.replaceChildren();
  const value = document.createElement('strong');
  value.textContent = `${kg(r.weightKg)} kg`;
  const date = document.createElement('span');
  date.textContent = longDate(r.date);
  tip.append(value, date);
  if (prev) {
    const d = Math.round((r.weightKg - prev.weightKg) * 100) / 100;
    const change = document.createElement('span');
    change.className = 'trend-tip__change';
    change.textContent = d === 0 ? '和前一天一样' : `比前一天 ${d > 0 ? '+' : '−'}${kg(Math.abs(d))}`;
    tip.append(change);
  }
  tip.hidden = false;
  // keep the tooltip inside the chart, above the point
  const scale = chartBox.clientWidth / W;
  const tw = tip.offsetWidth;
  const left = Math.min(Math.max(px * scale - tw / 2, 0), chartBox.clientWidth - tw);
  tip.style.left = `${left}px`;
  tip.style.top = `${Math.max(py * scale - tip.offsetHeight - 14, 0)}px`;
}

function hideTip() {
  tip.hidden = true;
}

// ---------- wiring ----------

$('trend-btn').addEventListener('click', openSheet);
$('trend-retry').addEventListener('click', () => refresh(false));
sheet.querySelectorAll('[data-close]').forEach((node) => node.addEventListener('click', closeSheet));
sheet.querySelectorAll('input[name="trend-range"]').forEach((input) =>
  input.addEventListener('change', () => {
    state.range = input.value;
    if (state.records.length) draw(true);
  }),
);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !sheet.hidden) closeSheet();
});
window.addEventListener('resize', () => {
  if (!sheet.hidden && !body.hidden && state.records.length) draw(false);
});
