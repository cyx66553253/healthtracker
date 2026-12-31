// Shared center toast: a black HUD in the middle of the screen.
//
//   import { toast } from './toast.js';
//   toast.success('记录成功', '70.5 kg');   // pink badge, drawn check, sparkles
//   toast.error('保存失败', '网络错误');     // red badge, drawn cross, shake
//   toast.info('还没保存', '记录功能还没接入'); // neutral badge
//   showToast({ type: 'user', title, message, badge }); // a caller-built badge
//
// Each call replaces the toast on screen. It never blocks taps.
// Styles live in toast.css.

const DEFAULT_DURATION = 2200;
const LEAVE_MS = 250;
const SPARKS = 8;

const MARKS = {
  success: '<path class="toast__mark" pathLength="1" d="M15 27.5l7.5 7.5L37.5 19" />',
  error: '<path class="toast__mark" pathLength="1" d="M18.5 18.5l15 15m0-15l-15 15" />',
  info: '<path class="toast__mark" pathLength="1" d="M26 16.5v.5m0 7v12" />',
};

let root;
let hideTimer;
let leaveTimer;

function ensureRoot() {
  if (!root) {
    root = document.createElement('div');
    root.setAttribute('role', 'status');
    root.setAttribute('aria-live', 'polite');
    root.hidden = true;
    document.body.append(root);
  }
  return root;
}

export function showToast({ type = 'info', title = '', message = '', duration = DEFAULT_DURATION, badge: custom = null } = {}) {
  const el = ensureRoot();
  const kind = custom ? type : MARKS[type] ? type : 'info';
  clearTimeout(hideTimer);
  clearTimeout(leaveTimer);

  const badge = custom ?? document.createElement('div');
  if (!custom) {
    badge.className = 'toast__badge';
    badge.innerHTML = `<svg viewBox="0 0 52 52" aria-hidden="true">${MARKS[kind]}</svg>`;
  }
  if (kind === 'success') {
    for (let i = 0; i < SPARKS; i += 1) {
      const spark = document.createElement('span');
      spark.className = 'toast__spark';
      spark.style.setProperty('--a', `${(360 / SPARKS) * i}deg`);
      badge.append(spark);
    }
  }
  const titleEl = document.createElement('p');
  titleEl.className = 'toast__title';
  titleEl.textContent = title;
  const messageEl = document.createElement('p');
  messageEl.className = 'toast__message';
  messageEl.textContent = message;

  el.className = `toast toast--${kind}`;
  el.replaceChildren(badge, titleEl, messageEl);
  el.hidden = false;
  void el.offsetWidth; // restart the entrance animation when replacing a toast
  el.classList.add('is-visible');

  hideTimer = setTimeout(hideToast, duration);
}

export function hideToast() {
  if (!root || root.hidden) return;
  clearTimeout(hideTimer);
  root.classList.remove('is-visible');
  root.classList.add('is-leaving');
  leaveTimer = setTimeout(() => {
    root.hidden = true;
    root.classList.remove('is-leaving');
  }, LEAVE_MS);
}

export const toast = {
  success: (title, message, options) => showToast({ ...options, type: 'success', title, message }),
  error: (title, message, options) => showToast({ ...options, type: 'error', title, message }),
  info: (title, message, options) => showToast({ ...options, type: 'info', title, message }),
};
