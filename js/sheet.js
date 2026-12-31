// Bottom sheets and confirmation dialogs.
import { createMotion, project, rubberband, prefersReducedMotion } from './motion.js';

const overlay = document.getElementById('overlay');
const stack = [];

function lockBackground() {
  document.getElementById('stage').inert = stack.length > 0;
  stack.forEach((entry, i) => { entry.root.inert = i < stack.length - 1; });
}

function present(root, surface, { onEscape, focus }) {
  const returnFocus = document.activeElement;
  const scrim = root.querySelector('.scrim');
  const height = () => surface.offsetHeight + 24;
  const motion = createMotion((y) => {
    // At rest there is no transform, so the sheet does not hold on to its own layer.
    if (!prefersReducedMotion()) surface.style.transform = y ? `translate3d(0, ${y}px, 0)` : '';
    scrim.style.opacity = Math.max(0, Math.min(1, 1 - y / height()));
  });
  const entry = { root, onEscape, closed: false };

  overlay.append(root);
  stack.push(entry);
  lockBackground();
  motion.set(height());
  motion.to(0, { response: 0.36 });
  (focus?.() ?? surface).focus({ preventScroll: true });

  entry.motion = motion;
  entry.height = height;
  entry.close = (velocity = 0) => {
    if (entry.closed) return;
    entry.closed = true;
    stack.splice(stack.indexOf(entry), 1);
    // The page is usable at once; the sheet finishes leaving on its own.
    root.classList.add('leaving');
    lockBackground();
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    motion.to(height(), { velocity, response: 0.32, onDone: () => root.remove() });
  };
  return entry;
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && stack.length) stack.at(-1).onEscape();
});

/** Action-sheet style choice. Resolves with the chosen value, or null when cancelled. */
export function choose({ title, message = '', actions, cancel = 'ביטול' }) {
  return new Promise((resolve) => {
    const root = document.createElement('div');
    root.className = 'layer';
    root.innerHTML = `
      <div class="scrim"></div>
      <div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title" tabindex="-1">
        <div class="dialog-card">
          <div class="dialog-text"><h2 id="dialog-title"></h2><p></p></div>
          <div class="dialog-actions"></div>
        </div>
        <button type="button" class="dialog-cancel"></button>
      </div>`;
    root.querySelector('h2').textContent = title;
    const p = root.querySelector('p');
    if (message) p.textContent = message; else p.remove();
    const surface = root.querySelector('.dialog');
    let entry;
    const done = (value) => {
      if (entry.closed) return;
      entry.close();
      resolve(value);
    };
    for (const action of actions) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = action.label;
      button.classList.toggle('destructive', Boolean(action.destructive));
      button.onclick = () => done(action.value);
      root.querySelector('.dialog-actions').append(button);
    }
    const cancelButton = root.querySelector('.dialog-cancel');
    cancelButton.textContent = cancel;
    cancelButton.onclick = () => done(null);
    root.querySelector('.scrim').onclick = () => done(null);
    entry = present(root, surface, { onEscape: () => done(null) });
  });
}

/**
 * Form sheet. `onSave(form)` returns true, or a promise of it, to close the sheet; anything else keeps it open.
 * Leaving with unsaved input asks first.
 */
export function openSheet({ title, body, save = 'שמירה', onSave, onInput, onClick, onReady }) {
  const root = document.createElement('div');
  root.className = 'layer';
  root.innerHTML = `
    <div class="scrim"></div>
    <form class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" tabindex="-1" novalidate autocomplete="off">
      <header class="sheet-head">
        <span class="grabber"></span>
        <button type="button" class="text-button" data-close>ביטול</button>
        <h2 id="sheet-title"></h2>
      </header>
      <div class="sheet-body">${body}</div>
      <footer class="sheet-foot"><button type="submit" class="pill primary"></button></footer>
    </form>`;
  root.querySelector('h2').textContent = title;
  root.querySelector('[type=submit]').textContent = save;
  const form = root.querySelector('form');
  const head = root.querySelector('.sheet-head');
  const snapshot = () => JSON.stringify([...new FormData(form)]);
  let clean;
  let asking = false;
  let entry;

  const requestClose = async (velocity = 0) => {
    if (asking || entry.closed) return;
    if (snapshot() === clean) return entry.close(velocity);
    entry.motion.to(0, { velocity });
    asking = true;
    const discard = await choose({
      title: 'לצאת בלי לשמור?',
      message: 'השינויים שהזנת יימחקו.',
      actions: [{ label: 'יציאה בלי שמירה', value: true, destructive: true }],
      cancel: 'המשך עריכה',
    });
    asking = false;
    if (discard) entry.close();
  };

  form.addEventListener('input', (e) => {
    const field = e.target.closest('.field');
    if (field) clearError(field);
    onInput?.(form, e.target);
  });
  form.addEventListener('click', (e) => {
    if (!entry.closed) onClick?.(form, e.target, () => entry.close());
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (entry.closed) return;
    form.querySelectorAll('.field').forEach(clearError);
    const finish = (done) => {
      if (done === true) entry.close();
      else form.querySelector('[aria-invalid=true]')?.focus();
    };
    const result = onSave(form);
    if (!(result instanceof Promise)) return finish(result);
    const button = root.querySelector('[type=submit]');
    button.disabled = true;
    result.catch(() => false).then((done) => { button.disabled = false; finish(done); });
  });
  root.querySelector('[data-close]').onclick = () => requestClose();
  root.querySelector('.scrim').onclick = () => requestClose();

  entry = present(root, form, { onEscape: () => requestClose() });
  onReady?.(form);
  clean = snapshot();

  // Drag to dismiss, 1:1 with the finger, from wherever it was grabbed.
  let drag = null;
  head.addEventListener('pointerdown', (e) => {
    if (e.button || e.target.closest('button') || entry.closed) return;
    entry.motion.stop();
    head.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, start: e.clientY - entry.motion.value, history: [[e.timeStamp, e.clientY]] };
  });
  head.addEventListener('pointermove', (e) => {
    if (e.pointerId !== drag?.id) return;
    drag.history.push([e.timeStamp, e.clientY]);
    if (drag.history.length > 5) drag.history.shift();
    const y = e.clientY - drag.start;
    entry.motion.set(y >= 0 ? y : rubberband(y, form.offsetHeight) * 0.25);
  });
  const release = (e) => {
    if (e.pointerId !== drag?.id) return;
    const [t0, y0] = drag.history[0];
    const [t1, y1] = drag.history.at(-1);
    const velocity = t1 > t0 && e.timeStamp - t1 < 80 ? ((y1 - y0) / (t1 - t0)) * 1000 : 0;
    drag = null;
    const landing = entry.motion.value + project(velocity);
    if (e.type === 'pointerup' && landing > entry.height() / 2) requestClose(velocity);
    else entry.motion.to(0, { velocity, damping: velocity ? 0.85 : 1 });
  };
  head.addEventListener('pointerup', release);
  head.addEventListener('pointercancel', release);
  return entry;
}

let picker; // held here: an input that nothing points to may be discarded before the file comes back

/** Lets the person choose a backup file. */
export function pickFile(onFile) {
  picker = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
  picker.onchange = (e) => e.target.files[0] && onFile(e.target.files[0]);
  picker.click();
}

export function setError(form, name, message) {
  const input = form.elements[name];
  const field = input.closest('.field');
  clearError(field);
  input.setAttribute('aria-invalid', 'true');
  const p = document.createElement('p');
  p.className = 'field-error';
  p.id = `error-${name}`;
  p.textContent = message;
  input.setAttribute('aria-describedby', p.id);
  field.append(p);
}

export function clearError(field) {
  field.querySelector('.field-error')?.remove();
  const input = field.querySelector('[aria-invalid]');
  input?.removeAttribute('aria-invalid');
  input?.removeAttribute('aria-describedby');
}

// iOS lays the keyboard over the page: reserve its height so the last fields stay reachable.
if (window.visualViewport) {
  const sync = () => {
    const hidden = Math.max(0, window.innerHeight - visualViewport.height - visualViewport.offsetTop);
    document.documentElement.style.setProperty('--keyboard', `${Math.round(hidden)}px`);
  };
  visualViewport.addEventListener('resize', sync);
  visualViewport.addEventListener('scroll', sync);
}
