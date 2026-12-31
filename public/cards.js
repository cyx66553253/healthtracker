// Helpers shared by food cards and exercise cards.

import { holdUser } from './user.js';

export const FLY_OUT_MS = 650;
export const COLLAPSE_MS = 280;

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const trimNumber = (n) => String(Number(Number(n).toFixed(2)));

export const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Keep the card list newest first, whichever module adds the card.
export function insertCard(list, card) {
  const created = card.dataset.created || '';
  const next = [...list.children].find((c) => (c.dataset.created || '') < created);
  list.insertBefore(card, next ?? null);
}

export async function collapseCard(card) {
  card.style.height = `${card.offsetHeight}px`;
  void card.offsetHeight; // commit the fixed height before animating to 0
  card.classList.add('is-collapsing');
  card.style.height = '0px';
  await sleep(COLLAPSE_MS);
  card.remove();
}

// Sheet writes go out one at a time. The food record reads, adds and writes a
// cell, so two at once could lose one; exercise totals must be computed after
// the previous exercise write has landed.
let writeChain = Promise.resolve();
export function enqueueWrite(task) {
  const release = holdUser(); // no switching users until this write has landed
  const run = writeChain.then(task, task);
  writeChain = run.catch(() => {});
  run.then(release, release);
  return run;
}
