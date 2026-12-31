// Who is using the app: Bro (the default; every feature so far is his) or
// Baby (the same screens, her own workflows).
//
// - The choice is kept on the phone (ht:user) and shown by the header switch.
// - Things kept on the phone are per user: Bro keeps the original keys, so
//   nothing already saved moves; Baby gets her own (ht:baby:…).
// - Every /api call goes through api(), which tells the server who is asking
//   (X-Health-User). An endpoint a user does not have yet never leaves the
//   phone: it answers like a failed request, so each screen shows its usual
//   error with a "not wired up yet" message. To give Baby another feature,
//   add its path to her list here and teach that endpoint about her.

const USER_KEY = 'ht:user';

export const USERS = {
  bro: { name: 'Bro', apis: 'all' },
  baby: { name: 'Baby', apis: ['/api/weight', '/api/weight-trend', '/api/food', '/api/food-record', '/api/exercise', '/api/calorie-gap', '/api/push'] },
};

export const NOT_READY = 'Baby 的接口还没接上，先占个位～';

let current = readUser();
document.documentElement.dataset.user = current;

function readUser() {
  try {
    return localStorage.getItem(USER_KEY) === 'baby' ? 'baby' : 'bro';
  } catch {
    return 'bro';
  }
}

export const currentUser = () => current;

// 'ht:pendingFoods' → Bro: 'ht:pendingFoods', Baby: 'ht:baby:pendingFoods'
export function userKey(base) {
  return current === 'bro' ? base : base.replace(/^ht:/, `ht:${current}:`);
}

export function setUser(next) {
  if (!USERS[next] || next === current) return false;
  current = next;
  try {
    localStorage.setItem(USER_KEY, next);
  } catch {
    // still switches for this visit
  }
  document.documentElement.dataset.user = next;
  window.dispatchEvent(new CustomEvent('userchange', { detail: next }));
  return true;
}

export function api(url, options = {}) {
  const { apis } = USERS[current];
  const path = String(url).split('?')[0];
  if (apis === 'all' || apis.includes(path)) {
    const headers = new Headers(options.headers);
    headers.set('X-Health-User', current);
    return fetch(url, { ...options, headers });
  }
  return Promise.resolve(
    new Response(JSON.stringify({ ok: false, error: NOT_READY }), {
      status: 501,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

// While a save is on its way the switch waits: its result belongs to whoever started it.
let holds = 0;
export function holdUser() {
  holds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
  };
}
export const userHeld = () => holds > 0;
