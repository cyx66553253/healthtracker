// Who is using the app: Bro (the default; every feature so far is his) or
// Baby (the same screens; her workflows are not set up yet).
//
// - The choice is kept on the phone (ht:user) and shown by the header switch.
// - Things kept on the phone are per user: Bro keeps the original keys, so
//   nothing already saved moves; Baby gets her own (ht:baby:…).
// - Every /api call goes through api(). For Baby it does not leave the phone
//   yet: it answers like a failed request, so each screen shows its usual
//   error with a "not wired up yet" message. When Baby's workflows exist,
//   this is the one place that routes her calls.

const USER_KEY = 'ht:user';

export const USERS = {
  bro: { name: 'Bro', ready: true },
  baby: { name: 'Baby', ready: false },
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

export function api(url, options) {
  if (USERS[current].ready) return fetch(url, options);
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
