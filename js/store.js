// Persistence on the device. All writes go through update().
// Without a lock the data is plain JSON under KEY. With one it is only in the vault, encrypted.
import { normalizeData } from './model.js';
import { importKey, newKey, seal, unseal, wrapWithCode } from './vault.js';

const KEY = 'fixed-bills.v1';
const VAULT = 'fixed-bills.vault';
const listeners = new Set();
const empty = () => normalizeData({ version: 2, services: [] });
let data = empty();
export let loadFailed = false;

let vault = null; // what is written on the device while there is a lock
let key = null; // in memory only, once the lock was opened
let kept = data; // the content of the last write that succeeded
let writes = Promise.resolve(); // one after the other, in the order of the changes
let onFailure = () => {};

export function load(storage = globalThis.localStorage) {
  const locked = storage.getItem(VAULT);
  if (locked) {
    // An unreadable vault still counts as a lock: only a reset gets past it.
    try { vault = JSON.parse(locked) ?? {}; } catch { vault = {}; }
    return;
  }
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
const show = (next) => {
  data = next;
  listeners.forEach((fn) => fn());
};

/** Applies a change to a copy, saves it, and only then shows it. Throws when saving fails. */
export function update(change, storage = globalThis.localStorage) {
  const draft = structuredClone(data);
  const next = normalizeData(change(draft) ?? draft);
  if (vault) {
    if (!key) throw new Error('locked');
    // Encrypting takes a moment, so here the change shows first. If it cannot be saved it is taken back.
    write(() => seal(key, next), storage).then(() => { kept = next; }, () => {
      if (data === next) show(kept);
      onFailure();
    });
  } else storage.setItem(KEY, JSON.stringify(next));
  show(next);
}

// ---------- the lock ----------

export const hasLock = () => Boolean(vault);
export const isOpen = () => Boolean(key);
export const hasFace = () => Boolean(vault?.face);
export const getVault = () => vault;
/** Called when a change to locked data could not be saved. */
export const whenSaveFails = (fn) => { onFailure = fn; };
export const settled = () => writes;

/** Puts new parts into the vault. The queue goes on after a write that failed. */
function write(parts, storage) {
  const done = writes.then(async () => {
    const next = { ...vault, ...await parts() };
    storage.setItem(VAULT, JSON.stringify(next));
    vault = next;
  });
  writes = done.catch(() => {});
  return done;
}

/** Encrypts everything. The plain copy goes only after the encrypted one was read back and opened. */
export async function lock(code, storage = globalThis.localStorage) {
  const raw = newKey();
  const fresh = await importKey(raw);
  const content = data;
  const next = { v: 1, code: await wrapWithCode(raw, code), ...await seal(fresh, content) };
  storage.setItem(VAULT, JSON.stringify(next));
  try {
    const back = await unseal(fresh, JSON.parse(storage.getItem(VAULT)));
    if (JSON.stringify(back) !== JSON.stringify(content) || data !== content) throw new Error('not the same');
  } catch (error) {
    storage.removeItem(VAULT);
    throw error;
  }
  storage.removeItem(KEY);
  [vault, key, kept] = [next, fresh, content];
  return raw;
}

/** Opens the vault with its raw key. Until then nothing of the data is in memory. */
export async function open(raw, storage = globalThis.localStorage) {
  const opened = await importKey(raw);
  const content = normalizeData(await unseal(opened, vault));
  [key, kept, data] = [opened, content, content];
  storage.removeItem(KEY); // left over only if locking or unlocking was cut short
}

export const setCode = async (raw, code, storage = globalThis.localStorage) => write(async () => ({ code: await wrapWithCode(raw, code) }), storage);
export const setFace = (face, storage = globalThis.localStorage) => write(async () => ({ face }), storage);

/** Back to plain data. */
export async function unlockForGood(storage = globalThis.localStorage) {
  await writes;
  storage.setItem(KEY, JSON.stringify(data));
  storage.removeItem(VAULT);
  [vault, key] = [null, null];
}

/** For a forgotten code: the locked data is replaced, by a backup or by nothing. */
export async function reset(content = empty(), storage = globalThis.localStorage) {
  await writes;
  storage.setItem(KEY, JSON.stringify(content));
  storage.removeItem(VAULT);
  [vault, key, data] = [null, null, content];
}
