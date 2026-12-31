// Persistence on the device. All writes go through update().
import { normalizeData } from './model.js';

const KEY = 'fixed-bills.v1';
const listeners = new Set();
let data = normalizeData({ version: 2, services: [] });
export let loadFailed = false;

export function load(storage = globalThis.localStorage) {
  const saved = storage.getItem(KEY);
  if (!saved) return;
  try {
    data = normalizeData(JSON.parse(saved));
  } catch {
    // Keep the unreadable copy aside so that the next save does not destroy it.
    storage.setItem(`${KEY}.corrupt`, saved);
    loadFailed = true;
  }
}

export const getData = () => data;
export const getService = (id) => data.services.find((s) => s.id === id) ?? null;
export const getCard = (id) => data.cards.find((c) => c.id === id) ?? null;
export const getIncome = (id) => data.incomes.find((x) => x.id === id) ?? null;
export const subscribe = (fn) => listeners.add(fn);

/** Applies a change to a copy, saves it, and only then shows it. Throws when saving fails. */
export function update(change, storage = globalThis.localStorage) {
  const draft = structuredClone(data);
  const next = normalizeData(change(draft) ?? draft);
  storage.setItem(KEY, JSON.stringify(next));
  data = next;
  listeners.forEach((fn) => fn());
}
