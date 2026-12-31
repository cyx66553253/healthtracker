// The Bro / Baby pill at the top of the header.

import { currentUser, setUser, userHeld, USERS } from './user.js';
import { toast } from './toast.js';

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
  toast.info(`Hi ${USERS[next].name}～`, USERS[next].ready ? '' : '界面先占位，接口还在准备中');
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
