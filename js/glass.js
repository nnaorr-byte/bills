// The signature: every service is a glass vessel. The etched line is the expected price,
// the liquid is the bill, and whatever rises above the line turns red.
// No SVG filters: Safari redraws them on every frame, so all softness here is layered strokes.
// The water never stops. Each wave is a layer of its own that only slides sideways, so nothing is redrawn.
import { createMotion, prefersReducedMotion } from './motion.js';

// hi, lo: the liquid in a vessel. tank: the liquid behind text, with the text colour that reads on both of its ends.
// pace: seconds for one wave to pass, so that no two vessels move together.
export const LIQUIDS = {
  electricity: { hi: '#ffc21a', lo: '#ff9500', tank: ['#ffc21a', '#ffa114'], ink: '#201400', pace: 2.8 },
  water: { hi: '#38b6ff', lo: '#0066ff', tank: ['#0a6be0', '#0046c4'], ink: '#ffffff', pace: 4.6 },
  gas: { hi: '#ff9a3d', lo: '#ff4b1f', tank: ['#ffa04a', '#ff7a3d'], ink: '#240a00', pace: 3.2 },
  internet: { hi: '#a97bff', lo: '#5b2bff', tank: ['#7449f0', '#4a1fe0'], ink: '#ffffff', pace: 3.8 },
  mobile: { hi: '#22dcb4', lo: '#00a38d', tank: ['#2fdcb8', '#0dbb9e'], ink: '#00201a', pace: 4.2 },
  tv: { hi: '#ff7ab8', lo: '#e11d74', tank: ['#ff97c8', '#f56aa9'], ink: '#2b0016', pace: 5 },
  arnona: { hi: '#ff7d95', lo: '#e0244f', tank: ['#ff9db0', '#f77490'], ink: '#2b0009', pace: 5.6 },
  building: { hi: '#7fa3ff', lo: '#2f55e8', tank: ['#3f63ea', '#2340c0'], ink: '#ffffff', pace: 5.2 },
  insurance: { hi: '#8fe05a', lo: '#2fa336', tank: ['#9be36a', '#5fc652'], ink: '#071f04', pace: 4.8 },
  subscription: { hi: '#e98bff', lo: '#a824e0', tank: ['#ec9dff', '#d071f2'], ink: '#26003a', pace: 3.6 },
  other: { hi: '#9fb0c4', lo: '#54687f', tank: ['#5b6f87', '#3c4d63'], ink: '#ffffff', pace: 5.4 },
  total: { hi: '#8f78ff', lo: '#3512d6', tank: ['#6446ff', '#3512d6'], ink: '#ffffff', pace: 7 },
};

// Closed silhouettes on a 100 x 100 stage.
const SHAPES = {
  electricity: 'M59 5c4-5 11-2 10 4l-6 27h17c6 0 9 6 5 11L45 95c-4 5-11 2-10-4l6-30H22c-6 0-9-6-5-11z',
  water: 'M44 7c3-4 9-4 12 0 16 20 30 35 30 54a36 36 0 0 1-72 0C14 42 28 27 44 7z',
  gas: 'M47 5c1-4 6-5 9-2 17 15 30 31 30 54a36 38 0 0 1-72 0c0-14 6-24 14-32 3-3 7-2 8 2 1 4 3 6 5 7 5-8 6-17 6-29z',
  internet: 'M50 5a45 45 0 1 1 0 90 45 45 0 0 1 0-90z',
  mobile: 'M37 3h26a14 14 0 0 1 14 14v66a14 14 0 0 1-14 14H37a14 14 0 0 1-14-14V17A14 14 0 0 1 37 3z',
  tv: 'M18 14h64a14 14 0 0 1 14 14v38a14 14 0 0 1-14 14H67l4 8c2 4 0 7-4 7H33c-4 0-6-3-4-7l4-8H18A14 14 0 0 1 4 66V28a14 14 0 0 1 14-14z',
  arnona: 'M44 6a13 13 0 0 1 12 0l34 18c8 4 6 16-3 16h-2v32h2a11 11 0 0 1 0 22H13a11 11 0 0 1 0-22h2V40h-2c-9 0-11-12-3-16z',
  building: 'M24 5h30a11 11 0 0 1 11 11v18h13a11 11 0 0 1 11 11v39a11 11 0 0 1-11 11H24a11 11 0 0 1-11-11V16A11 11 0 0 1 24 5z',
  insurance: 'M44 5a16 16 0 0 1 12 0l25 9a11 11 0 0 1 7 10v24c0 24-14 38-33 46a13 13 0 0 1-10 0C26 86 12 72 12 48V24a11 11 0 0 1 7-10z',
  subscription: 'M41 10c4-8 14-8 18 0l7 14 16 2c9 1 12 12 6 18L77 55l3 16c1 9-8 15-15 11l-15-8-15 8c-7 4-16-2-15-11l3-16-11-11c-6-6-3-17 6-18l16-2z',
  other: 'M27 4h46a11 11 0 0 1 11 11v73c0 7-6 9-11 5l-6-5-8 6c-5 4-13 4-18 0l-8-6-6 5c-5 4-11 2-11-5V15A11 11 0 0 1 27 4z',
};

// Details etched on the front of the glass.
const ETCHED = {
  internet: '<ellipse cx="50" cy="50" rx="19" ry="44"/><path d="M8 34h84M8 66h84"/>',
  mobile: '<path d="M43 12h14"/>',
  tv: '<path d="M42 35v26l22-13z"/>',
  arnona: '<path d="M33 42v29M50 42v29M67 42v29M15 41h70M15 72h70"/>',
  building: '<path d="M27 22h22M27 37h22M27 54h22M27 70h22M66 36v57"/>',
  insurance: '<path d="m34 50 12 12 21-23"/>',
  other: '<path d="M32 22h36M32 36h36M32 56h20"/>',
};

const LINE = 44; // the expected price, on the vessel's own scale
const REACH = 28;
const STAGE = 106; // the drawing is 100 x 100 with 3 around it
const share = (y) => `${(((y + 3) / STAGE) * 100).toFixed(2)}%`;

/** Two equal waves side by side: sliding by one of them ends exactly where it began. */
function wave(length, height, depth) {
  const one = (x) => `C${x + length / 6} ${-height} ${x + length / 3} ${-height} ${x + length / 2} 0S${x + (length * 5) / 6} ${height} ${x + length} 0`;
  return `M0 0${one(0)}${one(length)}V${depth}H0z`;
}
/** One sliding layer. The box starts CREST above the still surface, to leave room for the top of the wave. */
const CREST = 12;
const layer = (kind, { length, height, depth, fill, stage }) =>
  `<svg class="wave ${kind}" viewBox="0 ${-CREST} ${length * 2} ${depth + CREST}" preserveAspectRatio="none" style="top:${((-CREST / stage) * 100).toFixed(2)}%;height:${(((depth + CREST) / stage) * 100).toFixed(2)}%"><path d="${wave(length, height, depth)}" ${fill}/></svg>`;
/** Water is drawn again on every change; starting from the clock keeps the waves where they were. */
const clock = (pace) => `--pace:${pace}s;--clock:-${(performance.now() / 1000).toFixed(2)}s`;

/** Gradients and outlines used by all vessels, added to the page once. */
export function installGlass() {
  const stops = (list) => list.map(([at, color, opacity = 1]) => `<stop offset="${at}" stop-color="${color}" stop-opacity="${opacity}"/>`).join('');
  document.body.insertAdjacentHTML('beforeend', `<svg class="glass-defs" width="0" height="0" aria-hidden="true"><defs>
    <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1">${stops([[0, '#fff'], [0.45, '#fff', 0.14], [1, '#fff', 0.72]])}</linearGradient>
    <radialGradient id="shine">${stops([[0, '#fff', 0.42], [1, '#fff', 0]])}</radialGradient>
    ${Object.entries(SHAPES).map(([key, d]) => {
      const { hi, lo } = LIQUIDS[key];
      return `<clipPath id="cut-${key}"><path d="${d}"/></clipPath>
        <clipPath id="mould-${key}" clipPathUnits="objectBoundingBox"><path d="${d}" transform="scale(${1 / STAGE}) translate(3 3)"/></clipPath>
        <linearGradient id="fill-${key}" x1="0" y1="0" x2="0" y2="1">${stops([[0, hi], [0.72, lo], [1, lo]])}</linearGradient>
        <linearGradient id="pane-${key}" x1="0" y1="0" x2="1" y2="1">${stops([[0, '#fff', 0], [0.55, hi, 0.2], [1, lo, 0.34]])}</linearGradient>`;
    }).join('')}
  </defs></svg>`);
}

/** percent: signed distance from the expected price; null when there is nothing to compare; empty: no bill yet. */
export function vessel(key, { percent = null, empty = false, line = false } = {}) {
  const { hi, lo, pace } = LIQUIDS[key];
  const d = SHAPES[key];
  const move = percent ? Math.sign(percent) * Math.max(7, Math.min(REACH, Math.abs(percent) * 1.3)) : 0;
  const y = empty ? 88 : LINE - move;
  const water = (kind, depth, fill) => layer(kind, { length: STAGE, height: 5, depth, fill, stage: STAGE });
  const level = (layers) => `<span class="level" style="--y:${share(y)}">${layers}</span>`;
  return `<span class="vessel" style="--hi:${hi};--lo:${lo};${clock(pace)}" aria-hidden="true">
    <svg viewBox="-3 -3 106 106"><path class="back" d="${d}"/><path d="${d}" fill="url(#pane-${key})"/></svg>
    <span class="liquid" style="clip-path:url(#mould-${key})">
      ${level(water('far', 96, `fill="${hi}" opacity=".5"`) + water('near', 96, `fill="url(#fill-${key})"`))}
      ${move > 0 ? `<span class="excess" style="clip-path:inset(0 0 ${(100 - parseFloat(share(LINE))).toFixed(2)}%)">${level(water('near', REACH + 12, 'class="spill"'))}</span>` : ''}
    </span>
    <svg class="front" viewBox="-3 -3 106 106"><g clip-path="url(#cut-${key})">
      <ellipse cx="68" cy="86" rx="42" ry="26" fill="url(#shine)"/>
      ${line ? `<path class="mark" d="M0 ${LINE}h100"/>` : ''}
      <g class="etched">${ETCHED[key] ?? ''}</g>
      <path class="depth" d="${d}" stroke-width="13"/><path class="depth" d="${d}" stroke-width="8"/>
      <path d="${d}" fill="none" stroke="url(#rim)" stroke-width="5.500"/>
    </g>
    <path class="edge" d="${d}"/></svg>
  </span>`;
}

// ---------- the tank: a wide vessel that carries the headline amount ----------

const FLOOR = 72; // text starts under this height, so neither the line nor the surface ever goes below it
const BOTTOM = 236;

function tankLevels(percent) {
  if (percent == null) return { surface: 56, line: null };
  if (!percent) return { surface: 60, line: 60 };
  const gap = Math.min(50, 11 + Math.abs(percent) * 1.3);
  return percent > 0 ? { surface: FLOOR - gap, line: FLOOR } : { surface: FLOOR, line: FLOOR - gap };
}

const WAVE = 371; // a little wider than the tank, which may tilt
const percentOf = (y) => (y / BOTTOM) * 100;
const surfaceAt = (y, tilt = 0) => `translateY(${percentOf(y).toFixed(3)}%) rotate(${(tilt / 20).toFixed(3)}deg)`;
const spillTo = (line) => `inset(0 0 ${(100 - percentOf(line)).toFixed(3)}%)`;
const lineAt = (line) => (line == null ? -10 : line);

const dyes = ({ hi, lo, tank: [top, bottom], ink }) => ({ '--hi': hi, '--lo': lo, '--top': top, '--bottom': bottom, '--on': ink });
let count = 0;

export function tank(key, percent, body, extra = '') {
  const { surface, line } = tankLevels(percent);
  const id = `tank-${count += 1}`;
  const style = Object.entries(dyes(LIQUIDS[key])).map((pair) => pair.join(':')).join(';');
  const water = (kind, height, depth, fill) => layer(kind, { length: WAVE, height, depth, fill, stage: BOTTOM });
  return `<div class="tank ${extra}" data-percent="${percent ?? ''}" style="${style};${clock(LIQUIDS.total.pace)}">
    <div class="liquid" aria-hidden="true">
      <div data-surface style="transform:${surfaceAt(surface)}">
        ${water('far', 11, BOTTOM, 'style="fill:var(--hi)" opacity=".55"')}
        <svg class="dye" width="0" height="0"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--top)"/><stop offset=".84" style="stop-color:var(--bottom)"/></linearGradient></defs></svg>
        ${water('near', 9, BOTTOM, `fill="url(#${id})"`)}
      </div>
      <div data-spill style="clip-path:${spillTo(percent > 0 ? line : 0)}"><div data-surface style="transform:${surfaceAt(surface)}">${water('near', 9, 90, 'class="spill"')}</div></div>
      <svg class="scale" viewBox="0 0 350 ${BOTTOM}" preserveAspectRatio="none"><path data-line class="mark" d="M0 0H350" transform="translate(0 ${lineAt(line)})"/></svg>
    </div>
    <div class="tank-body">${body}</div>
  </div>`;
}

/** Changes the liquid of an existing tank to that of another service. */
export function dyeTank(element, key) {
  for (const [name, value] of Object.entries(dyes(LIQUIDS[key]))) element.style.setProperty(name, value);
}

const live = new WeakMap();

/** Springs that move an existing tank. The surface can be redirected while it is still moving. */
function motions(element) {
  if (live.has(element)) return live.get(element);
  const surfaces = element.querySelectorAll('[data-surface]');
  const mark = element.querySelector('[data-line]');
  const spill = element.querySelector('[data-spill]');
  const percent = element.dataset.percent === '' ? null : Number(element.dataset.percent);
  const start = tankLevels(percent);
  const now = { surface: start.surface, tilt: 0, line: lineAt(start.line), over: percent > 0 };
  const draw = () => {
    surfaces.forEach((el) => { el.style.transform = surfaceAt(now.surface, now.tilt); });
    mark.setAttribute('transform', `translate(0 ${now.line.toFixed(2)})`);
    spill.style.clipPath = spillTo(now.over ? Math.max(0, now.line) : 0);
  };
  const drive = (name) => createMotion((value) => { now[name] = value; draw(); }, now[name]);
  const entry = { now, surface: drive('surface'), line: drive('line'), tilt: drive('tilt') };
  live.set(element, entry);
  return entry;
}

function slosh({ tilt }, strength) {
  if (!prefersReducedMotion()) tilt.to(0, { velocity: strength, response: 0.75, damping: 0.16 });
}

/** Fills a tank that was just drawn, from the level the reader saw last or from empty. */
export function pour(element, from = BOTTOM + 14) {
  const m = motions(element);
  const target = m.now.surface;
  if (Math.abs(from - target) < 1) return;
  m.surface.set(from);
  m.surface.to(target, { response: 0.7, damping: 0.78 });
  slosh(m, Math.max(-520, Math.min(520, (from - target) * 5)));
}

/** Moves a tank to a new comparison, for example while an amount is typed. */
export function setTank(element, percent) {
  const m = motions(element);
  const { surface, line } = tankLevels(percent);
  const delta = m.now.surface - surface;
  m.now.over = percent > 0;
  element.dataset.percent = percent ?? '';
  m.surface.to(surface, { response: 0.5, damping: 0.7 });
  m.line.to(lineAt(line), { response: 0.4 });
  if (Math.abs(delta) > 2) slosh(m, Math.max(-420, Math.min(420, delta * 12)));
}

export const tankSurface = (element) => tankLevels(element.dataset.percent === '' ? null : Number(element.dataset.percent)).surface;
