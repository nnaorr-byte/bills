// The screen in front of a locked app: Face ID, the code, and the way on when the code was forgotten.
// A modal dialog, so that everything behind it is out of reach, also an open form.
import * as store from './store.js';
import { openWithCode, openWithFace } from './vault.js';
import { normalizeData } from './model.js';
import { vessel } from './glass.js';
import { pickFile } from './sheet.js';

const pill = (step, label, kind = '') => `<button type="button" class="pill ${kind}" data-step="${step}">${label}</button>`;

/** onOpen: the right code or face was given. onReset: the locked data was replaced. describe(data), backupText(): words for the reset. */
export function createGate({ onOpen, onReset, describe, backupText }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'gate';
  dialog.setAttribute('aria-labelledby', 'gate-title');
  document.body.append(dialog);
  let passed = true;
  let busy = false;
  let incoming = null; // a backup that was read and is waiting for a yes

  const VIEWS = {
    main: () => `${vessel('alarm')}
      <h2 id="gate-title">האפליקציה נעולה</h2>
      ${store.hasFace() ? pill('face', 'פתיחה עם Face ID', 'primary') : ''}
      <form novalidate autocomplete="off">
        <label class="field"><span class="field-label">קוד</span><input name="code" class="code" type="text" dir="ltr" maxlength="64" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" /></label>
        <button type="submit" class="pill ${store.hasFace() ? '' : 'primary'}">פתיחה עם הקוד</button>
      </form>
      <p class="gate-error" role="alert"></p>
      <button type="button" class="text-button" data-step="forgot">שכחתי את הקוד</button>`,
    forgot: () => `<h2 id="gate-title">איפוס ושחזור מגיבוי</h2>
      <p>בלי הקוד אין דרך לפתוח את הנתונים הנעולים. בוחרים קובץ גיבוי, והוא מחליף אותם. אחר כך אפשר לקבוע קוד חדש.</p>
      <p>${backupText()}</p>
      ${pill('pick', 'בחירת קובץ גיבוי', 'primary')}
      <p class="gate-error" role="alert"></p>
      <button type="button" class="text-button destructive" data-step="fresh">אין לי גיבוי</button>
      <button type="button" class="text-button" data-step="main">חזרה</button>`,
    picked: () => `<h2 id="gate-title">לשחזר מהגיבוי?</h2>
      <p>בגיבוי ${describe(incoming)}. הנתונים הנעולים יימחקו, והגיבוי יבוא במקומם.</p>
      ${pill('replace', 'שחזור מהגיבוי', 'primary')}
      <button type="button" class="text-button" data-step="forgot">ביטול</button>`,
    fresh: () => `<h2 id="gate-title">להתחיל מחדש בלי גיבוי?</h2>
      <p>כל הנתונים הנעולים יימחקו מהמכשיר, והאפליקציה תיפתח ריקה. אי אפשר לשחזר אותם.</p>
      ${pill('erase', 'מחיקת הכול', 'destructive')}
      <button type="button" class="text-button" data-step="forgot">ביטול</button>`,
  };
  const view = (name) => {
    dialog.dataset.view = name;
    dialog.innerHTML = `<div class="gate-body">${VIEWS[name]()}</div>`;
  };
  const complain = (text) => { dialog.querySelector('.gate-error').textContent = text; };

  /** One attempt at a time. It ends with the raw key, or with the words to show. */
  async function attempt(find, words) {
    if (busy) return;
    busy = true;
    dialog.classList.add('busy');
    complain('');
    try {
      const raw = await find();
      if (!raw) return complain(words);
      if (!store.isOpen()) await store.open(raw);
      passed = true;
      dialog.close();
      dialog.innerHTML = '';
      onOpen();
    } catch {
      complain(words);
    } finally {
      busy = false;
      dialog.classList.remove('busy');
    }
  }

  function pick() {
    pickFile(async (file) => {
      try {
        incoming = normalizeData(JSON.parse(await file.text()));
        view('picked');
      } catch { complain('הקובץ אינו גיבוי של האפליקציה. שום דבר לא נמחק.'); }
    });
  }

  async function reset(content) {
    try {
      await store.reset(content);
      passed = true;
      onReset(Boolean(content));
    } catch {
      view('forgot');
      complain('השמירה נכשלה. כדאי לפנות מקום במכשיר ולנסות שוב.');
    }
  }

  const steps = {
    face: () => attempt(() => openWithFace(store.getVault()), 'Face ID לא אושר. אפשר לנסות שוב, או להיכנס עם הקוד.'),
    pick,
    replace: () => reset(incoming),
    erase: () => reset(),
  };
  dialog.addEventListener('click', (e) => {
    const step = e.target.closest('[data-step]')?.dataset.step;
    if (!step || busy) return;
    if (steps[step]) steps[step]();
    else view(step);
  });
  dialog.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = e.target.elements.code;
    if (!input.value) return complain('מזינים את הקוד');
    attempt(async () => {
      const raw = await openWithCode(store.getVault(), input.value);
      if (!raw) input.select();
      return raw;
    }, 'הקוד לא נכון');
  });
  // Escape does not open the door.
  dialog.addEventListener('cancel', (e) => e.preventDefault());
  dialog.addEventListener('close', () => { if (!passed) dialog.showModal(); });

  return {
    show() {
      if (!passed) return;
      passed = false;
      view('main');
      dialog.showModal();
    },
    isShown: () => !passed,
    /** Nobody has started to open it, so the page may be reloaded. */
    isIdle: () => !passed && !busy && dialog.dataset.view === 'main' && !dialog.querySelector('.code').value,
  };
}
