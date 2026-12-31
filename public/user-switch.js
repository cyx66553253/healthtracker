// The Bro / Baby pill at the top of the header.

import { currentUser, setUser, userHeld } from './user.js';
import { toast, showToast } from './toast.js';

const root = document.getElementById('user-switch');
const options = [...root.querySelectorAll('.user-switch__opt')];

function sync() {
  options.forEach((opt) => opt.setAttribute('aria-checked', String(opt.dataset.user === currentUser())));
}

function choose(opt) {
  const next = opt.dataset.user;
  if (next === currentUser()) return;
  if (userHeld()) {
    toast.info('稍等一下', '正在记录，记完再切换');
    return;
  }
  setUser(next);
  sync();
  const avatar = opt.querySelector('.avatar');
  avatar.classList.remove('is-pop');
  void avatar.offsetWidth; // restart the hop
  avatar.classList.add('is-pop');
  greet(next);
}

// ---------- the switch toast: a little show for each of them ----------

const GREETINGS = {
  bro: { title: 'Bro 上线！', lines: ['酷哥模式已开启', '今天也要帅气打卡', '冲就完事了', '肌肉在召唤'] },
  baby: { title: 'Baby 驾到～', lines: ['甜心模式已开启', '今天也是可爱的一天', '记得多喝水哦', '元气满满，冲鸭'] },
};

// Bro: sunglasses drop onto his face, then lightning pops out ("deal with it")
const SHADES = `<svg class="toast__shades" viewBox="0 0 48 14" aria-hidden="true">
  <rect x="1" y="1.6" width="46" height="2.6" rx="1.3" fill="#121212" />
  <path d="M5 3h15.4v4.6c0 5-3.6 6.2-7.7 6.2S5 12.6 5 7.6z" fill="#121212" />
  <path d="M27.6 3H43v4.6c0 5-3.6 6.2-7.7 6.2s-7.7-1.2-7.7-6.2z" fill="#121212" />
  <path d="M8.6 6.6l3.4-2.2M31.2 6.6l3.4-2.2" stroke="#fff" stroke-opacity=".75" stroke-width="1.5" stroke-linecap="round" />
</svg>`;
const BOLT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.6 1.6 4.6 13.8h6L9.4 22.4 19.6 9.6h-6z" /></svg>';
const BOLTS = [
  { x: -46, y: -30, r: -20 },
  { x: 46, y: -26, r: 16 },
  { x: -50, y: 16, r: -8 },
  { x: 50, y: 20, r: 24 },
];

// Baby: a squishy pop, a little sway, and hearts floating up from behind her
// (sx: where a heart starts beside her, x: where it drifts to)
const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.2S4.4 16.6 2.4 12C.8 8.4 3 4.6 6.6 4.6c2.2 0 3.8 1.3 5.4 3.2 1.6-1.9 3.2-3.2 5.4-3.2 3.6 0 5.8 3.8 4.2 7.4-2 4.6-9.6 9.2-9.6 9.2z" /></svg>';
const HEARTS = [
  { sx: -28, x: -50, d: 0.35, s: 0.9 },
  { sx: 28, x: 48, d: 0.5, s: 1.1 },
  { sx: -24, x: -38, d: 0.75, s: 0.75 },
  { sx: 26, x: 40, d: 0.95, s: 0.85 },
  { sx: -30, x: -56, d: 1.1, s: 1 },
  { sx: 24, x: 34, d: 1.3, s: 0.8 },
];

function badgeFor(user) {
  const badge = document.createElement('div');
  badge.className = `toast__badge toast__badge--user is-${user}`;
  const avatar = `<span class="toast__avatar"><svg viewBox="0 0 48 48" aria-hidden="true"><use href="#avatar-${user}" /></svg></span>`;
  const extras =
    user === 'bro'
      ? SHADES + BOLTS.map((b, i) => `<span class="toast__bolt" style="--x:${b.x}px;--y:${b.y}px;--r:${b.r}deg;--d:${0.9 + i * 0.05}s">${BOLT}</span>`).join('')
      : HEARTS.map((h, i) => `<span class="toast__heart${i % 2 ? ' is-light' : ''}" style="--sx:${h.sx}px;--x:${h.x}px;--d:${h.d}s;--s:${h.s}">${HEART}</span>`).join('');
  badge.innerHTML = avatar + extras;
  return badge;
}

function greet(user) {
  const { title, lines } = GREETINGS[user];
  showToast({
    type: 'user',
    title,
    message: lines[Math.floor(Math.random() * lines.length)],
    badge: badgeFor(user),
    duration: 2600,
  });
}

options.forEach((opt) => opt.addEventListener('click', () => choose(opt)));
root.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  e.preventDefault();
  const next = options.find((o) => o.dataset.user !== currentUser());
  choose(next);
  next.focus();
});

sync();
