// The signature: every service is a glass vessel. The etched line is the expected price,
// the liquid is the bill, and whatever rises above the line turns red.
// The glass is thick: a clear wall runs along the whole outline, and the liquid shows inside it.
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
  bundle: { hi: '#c78bff', lo: '#7a1fe0', tank: ['#8a35ea', '#6712c4'], ink: '#ffffff', pace: 4 },
  streaming: { hi: '#ff8ad6', lo: '#c81fa0', tank: ['#ff9fdf', '#ee74c8'], ink: '#2b0020', pace: 3.4 },
  cloud: { hi: '#a4e1ff', lo: '#3a9fe8', tank: ['#aee4ff', '#6fbdf2'], ink: '#00182b', pace: 5.8 },
  car: { hi: '#4fdcf0', lo: '#0089b3', tank: ['#5fdff0', '#25b4d2'], ink: '#001c26', pace: 3.4 },
  health: { hi: '#5fe6a8', lo: '#009a5c', tank: ['#6ceab1', '#2fc787'], ink: '#00200f', pace: 4.4 },
  illness: { hi: '#ff9a8f', lo: '#e23b3b', tank: ['#ffab9f', '#fb8073'], ink: '#2b0500', pace: 3 },
  life: { hi: '#d9e34e', lo: '#8aa800', tank: ['#e0e95e', '#b4c92e'], ink: '#171c00', pace: 5 },
  home: { hi: '#7cc4ff', lo: '#1f74e0', tank: ['#1f6fd8', '#0f4fae'], ink: '#ffffff', pace: 5.4 },
  travel: { hi: '#ffc67a', lo: '#e8781a', tank: ['#ffcf8c', '#f79f4a'], ink: '#261000', pace: 4 },
  rent: { hi: '#ffdd66', lo: '#d99a00', tank: ['#ffe27a', '#ecb52e'], ink: '#201700', pace: 4.6 },
  loan: { hi: '#e6c48a', lo: '#a8722a', tank: ['#ecd09c', '#d0a05c'], ink: '#201200', pace: 6 },
  alarm: { hi: '#8fa9d0', lo: '#3f5c8f', tank: ['#4d6b9e', '#334d7c'], ink: '#ffffff', pace: 5.2 },
  education: { hi: '#66d2ff', lo: '#0a83d6', tank: ['#0b74bf', '#075795'], ink: '#ffffff', pace: 3.6 },
  gym: { hi: '#ff9d6b', lo: '#dc4a14', tank: ['#ffb088', '#fb8650'], ink: '#260a00', pace: 3.2 },
  vehicle: { hi: '#6fe3d2', lo: '#0a8c8c', tank: ['#7ee7d8', '#3cc2b6'], ink: '#00201e', pace: 4.8 },
  other: { hi: '#9fb0c4', lo: '#54687f', tank: ['#5b6f87', '#3c4d63'], ink: '#ffffff', pace: 5.4 },
  invest: { hi: '#5ff0d0', lo: '#00806e', tank: ['#0a7f70', '#045a50'], ink: '#ffffff', pace: 5 },
  income: { hi: '#86e0a2', lo: '#12884a', tank: ['#137a46', '#0a5a33'], ink: '#ffffff', pace: 5 },
  'card-blue': { hi: '#7db4ff', lo: '#1d5fe0', tank: ['#2467e2', '#0f45b4'], ink: '#ffffff', pace: 4.4 },
  'card-rose': { hi: '#ff9ab4', lo: '#d92b62', tank: ['#ffabc0', '#f97f9f'], ink: '#2b000d', pace: 5 },
  'card-gold': { hi: '#ffdf85', lo: '#c08a12', tank: ['#fbdc80', '#e2b347'], ink: '#221700', pace: 4.8 },
  'card-green': { hi: '#86e0a2', lo: '#12884a', tank: ['#137a46', '#0a5a33'], ink: '#ffffff', pace: 4.2 },
  'card-violet': { hi: '#c9a6ff', lo: '#7a35dd', tank: ['#7d3fe0', '#5c22b8'], ink: '#ffffff', pace: 5.4 },
  'card-black': { hi: '#98a1b6', lo: '#2b3142', tank: ['#3f475c', '#1f2434'], ink: '#ffffff', pace: 5.8 },
  total: { hi: '#8f78ff', lo: '#3512d6', tank: ['#6446ff', '#3512d6'], ink: '#ffffff', pace: 7 },
};

// Closed silhouettes on a 100 x 100 stage. A hole runs the other way round, so water flows past it.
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
  bundle: 'M18 26h25L28 10a5 5 0 0 1 8-7l14 16L64 3a5 5 0 0 1 8 7L57 26h25a14 14 0 0 1 14 14v40a14 14 0 0 1-14 14H18A14 14 0 0 1 4 80V40a14 14 0 0 1 14-14z',
  streaming: 'M19 17C19 7 29 1 38 6l48 32c9 6 9 18 0 24L38 94c-9 5-19-1-19-11z',
  cloud: 'M28 88a24 24 0 0 1-6-47A29 29 0 0 1 77 36a26 26 0 0 1-3 52z',
  car: 'M33 10h34a14 14 0 0 1 13 9l7 20a15 15 0 0 1 9 14v25a7 7 0 0 1-7 7v2a7 7 0 0 1-7 7h-6a7 7 0 0 1-7-7v-2H31v2a7 7 0 0 1-7 7h-6a7 7 0 0 1-7-7v-2a7 7 0 0 1-7-7V53a15 15 0 0 1 9-14l7-20a14 14 0 0 1 13-9z',
  health: 'M39 5h22a10 10 0 0 1 10 10v14h14a10 10 0 0 1 10 10v22a10 10 0 0 1-10 10H71v14a10 10 0 0 1-10 10H39a10 10 0 0 1-10-10V71H15A10 10 0 0 1 5 61V39a10 10 0 0 1 10-10h14V15A10 10 0 0 1 39 5z',
  illness: 'M50 93C45 93 7 66 4 39 2 20 15 8 29 8c9 0 17 5 21 13 4-8 12-13 21-13 14 0 27 12 25 31-3 27-41 54-46 54z',
  life: 'M29 4a15 15 0 1 1 0 30 15 15 0 0 1 0-30zM73 14a12.500 12.500 0 1 1 0 25 12.500 12.500 0 0 1 0-25zM29 39a25 25 0 0 1 25 25v21a10 10 0 0 1-10 10H14A10 10 0 0 1 4 85V64a25 25 0 0 1 25-25zM74 44a22 22 0 0 1 22 22v19a10 10 0 0 1-10 10H69a10 10 0 0 1-10-10V64c0-5-1-10-3-14 5-4 11-6 18-6z',
  home: 'M42 7a13 13 0 0 1 16 0l33 27a13 13 0 0 1 5 10v38a13 13 0 0 1-13 13H17A13 13 0 0 1 4 82V44a13 13 0 0 1 5-10z',
  travel: 'M17 25h14v-6a15 15 0 0 1 15-15h8a15 15 0 0 1 15 15v6h14a13 13 0 0 1 13 13v44a13 13 0 0 1-13 13H17A13 13 0 0 1 4 82V38a13 13 0 0 1 13-13zM42 25h16v-5a5 5 0 0 0-5-5h-6a5 5 0 0 0-5 5z',
  rent: 'M37 57a29 29 0 1 1 26 0v4h9a8 8 0 0 1 0 16h-9v3h5a8 8 0 0 1 0 16H46a9 9 0 0 1-9-9zM50 13a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  loan: 'M50 12A12.500 12.500 0 0 1 72.3 19.3A12.500 12.500 0 0 1 86.1 38.3A12.500 12.500 0 0 1 86.1 61.7A12.500 12.500 0 0 1 72.3 80.7A12.500 12.500 0 0 1 50.0 88.0A12.500 12.500 0 0 1 27.7 80.7A12.500 12.500 0 0 1 13.9 61.7A12.500 12.500 0 0 1 13.9 38.3A12.500 12.500 0 0 1 27.7 19.3A12.500 12.500 0 0 1 50.0 12.0z',
  alarm: 'M21 41v-8a29 29 0 0 1 58 0v8a13 13 0 0 1 12 13v28a13 13 0 0 1-13 13H22A13 13 0 0 1 9 82V54a13 13 0 0 1 12-13zM37 41h26v-8a13 13 0 0 0-26 0z',
  education: 'M35 15a12 12 0 0 1 12-11h6a12 12 0 0 1 12 11 28 28 0 0 1 22 27v41a12 12 0 0 1-12 12H25a12 12 0 0 1-12-12V42a28 28 0 0 1 22-27z',
  gym: 'M28 39l-5-17A14 14 0 0 1 37 4h26a14 14 0 0 1 14 18l-5 17a34 34 0 0 1 3 50 14 14 0 0 1-10 6H35a14 14 0 0 1-10-6 34 34 0 0 1 3-50zM42 33h16l4-13a3 3 0 0 0-3-4H41a3 3 0 0 0-3 4z',
  vehicle: 'M50 5a45 45 0 1 1 0 90 45 45 0 0 1 0-90zM22 42h56a29 29 0 0 0-56 0zM21 58a30 30 0 0 0 20 20V69a11 11 0 0 0-11-11zM59 78a30 30 0 0 0 20-20h-9a11 11 0 0 0-11 11z',
  invest: 'M75 4h11a10 10 0 0 1 10 10v72a10 10 0 0 1-10 10H14A10 10 0 0 1 4 86V67a10 10 0 0 1 10-10h11a10 10 0 0 0 10-10v-6a10 10 0 0 1 10-10h10a10 10 0 0 0 10-10v-7A10 10 0 0 1 75 4z',
  other: 'M27 4h46a11 11 0 0 1 11 11v73c0 7-6 9-11 5l-6-5-8 6c-5 4-13 4-18 0l-8-6-6 5c-5 4-11 2-11-5V15A11 11 0 0 1 27 4z',
};

// Details etched on the front of the glass.
const ETCHED = {
  internet: '<ellipse cx="50" cy="50" rx="19" ry="44"/><path d="M8 34h84M8 66h84"/>',
  mobile: '<path d="M43 12h14"/>',
  tv: '<path d="M42 35v26l22-13z"/>',
  arnona: '<path d="M33 48v23M50 48v23M67 48v23M15 72h70"/>',
  building: '<path d="M27 22h22M27 37h22M27 54h22M27 70h22M66 36v57"/>',
  insurance: '<path d="m34 50 12 12 21-23"/>',
  bundle: '<path d="M30 53a29 29 0 0 1 40 0M39 64a16 16 0 0 1 22 0M50 76h.01"/>',
  cloud: '<path d="M50 74V50M40 59l10-10 10 10"/>',
  car: '<path d="M24 40l6-16a5 5 0 0 1 5-3h30a5 5 0 0 1 5 3l6 16zM40 66h20"/><circle cx="22" cy="60" r="6"/><circle cx="78" cy="60" r="6"/>',
  health: '<path d="M50 67c-11-8-17-13-17-21a9 9 0 0 1 17-4 9 9 0 0 1 17 4c0 8-6 13-17 21z"/>',
  illness: '<path d="M12 50h21l8-15 13 31 8-16h26"/>',
  home: '<path d="M37 95V68a13 13 0 0 1 26 0v27"/>',
  travel: '<path d="M27 26v68M73 26v68"/>',
  loan: '<path d="M64 34 36 66"/><circle cx="37" cy="38" r="6"/><circle cx="63" cy="62" r="6"/>',
  alarm: '<circle cx="50" cy="62" r="6"/><path d="M50 68v11"/>',
  education: '<path d="M28 95V71a9 9 0 0 1 9-9h26a9 9 0 0 1 9 9v24M28 77h44M50 77v7M39 36h22"/>',
  gym: '<circle cx="50" cy="65" r="14"/>',
  invest: '<path d="M18 84 42 64l14 10 26-32M65 41h18v18"/>',
  other: '<path d="M32 22h36M32 36h36M32 56h20"/>',
};

// Every credit card has the same glass; only the liquid differs.
for (const key of Object.keys(LIQUIDS).filter((k) => k.startsWith('card-'))) {
  SHAPES[key] = 'M18 15h64a14 14 0 0 1 14 14v42a14 14 0 0 1-14 14H18A14 14 0 0 1 4 71V29a14 14 0 0 1 14-14z';
  ETCHED[key] = '<path d="M6 25h88" stroke-width="8"/><path d="M18 66h20M72 66h10"/>';
}

let count = 0; // for ids that must differ
const LINE = 44; // the expected price, on the vessel's own scale
const REACH = 28;
const WALL = 7; // thickness of the glass
const THIN = { electricity: 5.4, rent: 5.4, life: 5, loan: 6, vehicle: 3.4 }; // narrow shapes would have no room for water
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
    <radialGradient id="shine">${stops([[0, '#fff', 0.55], [1, '#fff', 0]])}</radialGradient>
    <linearGradient id="gloss" x1="0" y1="0" x2="0" y2="1">${stops([[0, '#fff', 0.36], [0.42, '#fff', 0.03], [1, '#fff', 0]])}</linearGradient>
    ${Object.entries(SHAPES).map(([key, d]) => {
      const { hi, lo } = LIQUIDS[key];
      return `<clipPath id="cut-${key}"><path d="${d}"/></clipPath>
        <clipPath id="mould-${key}" clipPathUnits="objectBoundingBox"><path d="${d}" transform="scale(${1 / STAGE}) translate(3 3)"/></clipPath>
        <linearGradient id="fill-${key}" x1="0" y1="0" x2="0" y2="1">${stops([[0, hi], [0.72, lo], [1, lo]])}</linearGradient>
        <linearGradient id="wall-${key}" x1="0" y1="0" x2="0" y2="1">${stops([[0, hi, 0.24], [1, lo, 0.36]])}</linearGradient>`;
    }).join('')}
  </defs></svg>`);
}

/** percent: signed distance from the expected price; null when there is nothing to compare; empty: no bill yet. */
export function vessel(key, { percent = null, empty = false, line = false } = {}) {
  const { hi, lo, pace } = LIQUIDS[key];
  const d = SHAPES[key];
  const move = percent ? Math.sign(percent) * Math.max(7, Math.min(REACH, Math.abs(percent) * 1.3)) : 0;
  const y = empty ? 82 : LINE - move;
  const wall = (THIN[key] ?? WALL) * 2;
  const id = `glyph-${count += 1}`;
  const outline = (name, width) => `<path class="${name}" d="${d}" stroke-width="${width}"/>`;
  const water = (kind, depth, fill) => layer(kind, { length: STAGE, height: 5, depth, fill, stage: STAGE });
  const level = (layers) => `<span class="level" style="--y:${share(y)}">${layers}</span>`;
  return `<span class="vessel" style="--hi:${hi};--lo:${lo};${clock(pace)}" aria-hidden="true">
    <svg viewBox="-3 -3 106 106"><path class="back" d="${d}"/></svg>
    <span class="liquid" style="clip-path:url(#mould-${key})">
      ${level(water('far', 96, `fill="${hi}" opacity=".5"`) + water('near', 96, `fill="url(#fill-${key})"`))}
      ${move > 0 ? `<span class="excess" style="clip-path:inset(0 0 ${(100 - parseFloat(share(LINE))).toFixed(2)}%)">${level(water('near', REACH + 12, 'class="spill"'))}</span>` : ''}
    </span>
    <svg class="front" viewBox="-3 -3 106 106"><g clip-path="url(#cut-${key})">
      ${line ? `<path class="mark" d="M0 ${LINE}h100"/>` : ''}
      ${ETCHED[key] ? `<clipPath id="${id}"><path d="M-10 -10H110V${y}H-10z"/></clipPath>
      <g class="etched" transform="translate(9 9) scale(.82)">${ETCHED[key]}</g>
      <g clip-path="url(#${id})"><g class="etched dry" transform="translate(9 9) scale(.82)">${ETCHED[key]}</g></g>` : ''}
      ${outline('seam', wall + 4.2)}${outline('lip', wall + 2.8)}${outline('wall', wall)}
      <path d="${d}" fill="none" stroke="url(#wall-${key})" stroke-width="${wall}"/>
      ${outline('seam', 4.6)}${outline('lip', 3)}
      <path d="${d}" fill="url(#gloss)"/>
      <ellipse class="glint" cx="30" cy="16" rx="17" ry="7" transform="rotate(-24 30 16)"/>
      <ellipse cx="72" cy="90" rx="24" ry="9" fill="url(#shine)"/>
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
