// The selection of the bottom bar: a drop that turns to clear glass while it is held, follows the
// finger from tab to tab, magnifies what is under it, and fills with colour again where it lands.
//
// The labels are drawn twice. The plain row has a hole where the drop is, and the drop shows its own,
// larger copy. That gives the look of a lens in Safari, which cannot bend a backdrop.
import { createMotion, prefersReducedMotion, project, rubberband } from './motion.js';

const SLOP = 8; // px a finger may drift and still tap
const GROW = { x: 0.15, y: 0.23 }; // how much the held drop is larger than a tab
const ZOOM = 0.13; // how much it magnifies

/** parts: elements of the bar. onPick(index): a drag ended on another tab. Taps stay ordinary clicks. */
export function createTabs({ bar, row, lens, copy }, { count, onPick }) {
  let cell = 0; // width of one tab
  let height = 0;
  let current = -1;
  let hold = null; // the finger, while it is down
  let landing = false;
  let swallowClick = false;
  let shown = 0; // left edge of the drop, from the left of the row
  let speed = 0; // px per second, smoothed
  let frame = 0;
  let last = 0;

  const redraw = () => { frame ||= requestAnimationFrame(draw); };
  const position = createMotion(redraw); // where the drop goes by itself
  const lag = createMotion(redraw); // from the finger to the middle of the drop
  const glass = createMotion(redraw); // 0 filled, 100 clear and grown

  // Tabs run right to left.
  const home = (index) => (count - 1 - index) * cell;
  const nearest = (x) => count - 1 - Math.max(0, Math.min(count - 1, Math.round(x / cell)));

  function held() {
    const x = hold.x - hold.left + lag.value - cell / 2;
    const end = (count - 1) * cell;
    if (x < 0) return -rubberband(-x, cell);
    return x > end ? end + rubberband(x - end, cell) : x;
  }

  function draw(now) {
    frame = 0;
    if (!cell) return;
    const seconds = last ? Math.min(Math.max((now - last) / 1000, 0.001), 0.1) : 1 / 60;
    last = now;
    const x = hold ? held() : position.value;
    speed += ((x - shown) / seconds - speed) * (1 - Math.exp(-seconds / 0.045));
    shown = x;

    // Close to its place, the drop starts to fill while it is still moving.
    if (landing && Math.abs(x - home(current)) < cell * 0.35) {
      landing = false;
      clear(false);
    }

    const calm = prefersReducedMotion();
    const grown = calm ? 0 : glass.value / 100;
    const stretch = calm ? 0 : Math.min(Math.abs(speed) / 5000, 0.16) * Math.max(0, Math.min(1, grown));
    const sx = 1 + GROW.x * grown + stretch;
    const sy = 1 + GROW.y * grown - stretch * 0.6;
    const zoom = 1 + ZOOM * grown;
    const middle = x + cell / 2;
    lens.style.transform = `translate3d(${x}px, 0, 0) scale(${sx}, ${sy})`;
    copy.style.transform = `translate(${cell / 2 - (middle * zoom) / sx}px, ${(height / 2) * (1 - zoom / sy)}px) scale(${zoom / sx}, ${zoom / sy})`;
    row.style.clipPath = `path(evenodd, '${outside()}${pillPath(middle, height / 2, (cell * sx) / 2, (height * sy) / 2, sx, sy)}')`;

    if (hold || landing || Math.abs(speed) > 4) redraw();
    else { last = 0; speed = 0; }
  }

  const outside = () => `M-40 -40H${cell * count + 40}V${height + 40}H-40Z`;
  function pillPath(cx, cy, w, h, sx, sy) {
    const r = Math.min(cell, height) / 2;
    const [rx, ry] = [r * sx, r * sy];
    const arc = (x, y) => `A${rx} ${ry} 0 0 1 ${x} ${y}`;
    return `M${cx - w + rx} ${cy - h}H${cx + w - rx}${arc(cx + w, cy - h + ry)}V${cy + h - ry}${arc(cx + w - rx, cy + h)}H${cx - w + rx}${arc(cx - w, cy + h - ry)}V${cy - h + ry}${arc(cx - w + rx, cy - h)}Z`;
  }

  function clear(on) {
    lens.classList.toggle('glass', on);
    glass.to(on ? 100 : 0, on ? { response: 0.28, damping: 0.78 } : { response: 0.42, damping: 0.72 });
  }

  /** Lets the drop go to the current tab from wherever it is, at the speed it has. */
  function land() {
    position.set(shown);
    landing = true;
    position.to(home(current), { velocity: speed, response: 0.36, damping: 0.84 });
    redraw();
  }

  function measure() {
    const box = row.getBoundingClientRect();
    if (!box.width) return;
    cell = box.width / count;
    height = box.height;
    Object.assign(lens.style, { left: `${bar.offsetLeft + row.offsetLeft}px`, top: `${bar.offsetTop + row.offsetTop}px`, width: `${cell}px`, height: `${height}px` });
    copy.style.width = `${box.width}px`;
    if (hold) return;
    shown = home(current);
    position.set(shown);
    draw(performance.now());
  }

  function release(cancelled) {
    const { moved } = hold;
    const picked = nearest(shown + project(speed, 0.99));
    hold = null;
    lag.stop();
    if (moved && !cancelled) {
      // Only the click of this very press, which may or may not come.
      swallowClick = true;
      setTimeout(() => { swallowClick = false; }, 60);
      if (picked !== current) return onPick(picked); // comes back through select()
    }
    land();
  }

  bar.addEventListener('pointerdown', (e) => {
    swallowClick = false;
    if (hold || !cell || !e.isPrimary || e.button) return;
    const { left } = row.getBoundingClientRect();
    const middle = shown + cell / 2;
    hold = { pointer: e.pointerId, left, x: e.clientX, fromX: e.clientX, fromY: e.clientY, moved: false };
    landing = false;
    position.stop();
    lag.set(middle - (e.clientX - left));
    // Held by its body it keeps its distance from the finger. From another tab it comes to the finger.
    if (Math.abs(lag.value) > cell / 2) lag.to(0, { response: 0.3, damping: 0.9 });
    clear(true);
    redraw();
  });
  addEventListener('pointermove', (e) => {
    if (e.pointerId !== hold?.pointer) return;
    hold.x = e.clientX;
    if (Math.hypot(e.clientX - hold.fromX, e.clientY - hold.fromY) > SLOP) hold.moved = true;
  });
  for (const type of ['pointerup', 'pointercancel']) {
    addEventListener(type, (e) => { if (e.pointerId === hold?.pointer) release(type === 'pointercancel'); });
  }
  bar.addEventListener('click', (e) => {
    if (!swallowClick) return;
    swallowClick = false;
    e.stopPropagation();
  }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden && hold) release(true); });
  new ResizeObserver(measure).observe(row);

  return {
    /** Moves the drop to a tab; the first time it is simply there. */
    select(index) {
      if (index === current) return;
      const first = current < 0;
      current = index;
      if (first || !cell) return measure();
      if (hold) return;
      clear(true);
      land();
    },
  };
}
