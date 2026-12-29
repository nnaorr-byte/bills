// Moving a tile by hand: hold it until it lifts, drag it, and the others make room.
// Tiles change places with the CSS `order` property. The nodes stay where they are, so the touch
// that holds one is never lost and the water inside keeps moving.
import { createMotion } from './motion.js';

const HOLD = 380; // ms until a press lifts the tile
const SLOP = 9; // px a finger may drift before the press counts as a scroll
const EDGE = 72; // px from the visible edge where the page starts to scroll by itself
const LIFT = 1.1;

/**
 * scroller: the element that scrolls. list: selector of the grid. bounds(): visible top and bottom, in client px.
 * onMove(id, index): called once the tile has landed in a new place.
 */
export function enableArranging(scroller, { list, bounds, onMove }) {
  let press = null; // a finger is down, not lifted yet
  let drag = null;
  let landing = null; // finishes the last drop at once
  let swallowClick = false;
  let pointer = null;

  const tilesOf = (grid) => [...grid.children].filter((li) => li.querySelector('[data-id]'));
  const spot = (li) => ({ x: li.offsetLeft, y: li.offsetTop });

  function forget() {
    clearTimeout(press?.timer);
    press = null;
  }

  function lift() {
    const { li, id, x, y } = press;
    const grid = li.parentElement;
    forget();
    if (!li.isConnected) return;
    const tiles = tilesOf(grid).map((el) => {
      const tile = { el, x: 0, y: 0 };
      const draw = () => { el.style.transform = tile.x || tile.y ? `translate3d(${tile.x}px, ${tile.y}px, 0)` : ''; };
      tile.mx = createMotion((v) => { tile.x = v; draw(); });
      tile.my = createMotion((v) => { tile.y = v; draw(); });
      return tile;
    });
    const from = tiles.findIndex((t) => t.el === li);
    const own = tiles[from];
    const home = spot(li);
    drag = { id, li, grid, tiles, own, from, order: [...tiles], x, y, dx: 0, dy: 0, scale: 1, history: [], frame: 0,
      grabX: x - home.x, grabY: y + scroller.scrollTop - home.y };
    drag.grow = createMotion((v) => { own.scale = v / 100; place(own); }, 100);
    own.scale = 1;
    [...grid.children].forEach((el) => { el.style.order = tiles.findIndex((t) => t.el === el) + 1 || 999; });
    grid.classList.add('arranging');
    li.classList.add('lifted');
    drag.grow.to(LIFT * 100, { response: 0.3, damping: 0.7 });
    drag.frame = requestAnimationFrame(follow);
  }

  const place = ({ el, x, y, scale }) => { el.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`; };

  /** Runs on every frame while a tile is held: edge scrolling, the tile under the finger, and its place. */
  function follow() {
    if (!drag) return;
    const { top, bottom } = bounds();
    const over = drag.y < top + EDGE ? drag.y - top - EDGE : drag.y > bottom - EDGE ? drag.y - bottom + EDGE : 0;
    if (over) scroller.scrollTop += Math.max(-1, Math.min(1, over / EDGE)) * 11;
    hold();
    drag.frame = requestAnimationFrame(follow);
  }

  function hold() {
    const { own } = drag;
    const at = { x: drag.x - drag.grabX, y: drag.y + scroller.scrollTop - drag.grabY };
    // The nearest place wins; the current one has a small advantage, so that nothing flickers on the border.
    const away = (t) => Math.hypot(t.el.offsetLeft - at.x, t.el.offsetTop - at.y) + (t === own ? 0 : 14);
    const nearest = drag.order.reduce((best, t) => (away(t) < away(best) ? t : best), own);
    if (nearest !== own) shift(drag.order.indexOf(nearest));
    const now = spot(own.el);
    own.x = at.x - now.x;
    own.y = at.y - now.y;
    place(own);
  }

  function shift(to) {
    const { own, order } = drag;
    const before = order.map((t) => ({ t, ...spot(t.el) }));
    order.splice(order.indexOf(own), 1);
    order.splice(to, 0, own);
    order.forEach((t, i) => { t.el.style.order = i + 1; });
    for (const { t, x, y } of before) {
      if (t === own) continue;
      const now = spot(t.el);
      if (now.x === x && now.y === y) continue;
      t.mx.set(t.x + x - now.x);
      t.my.set(t.y + y - now.y);
      t.mx.to(0, { response: 0.34 });
      t.my.to(0, { response: 0.34 });
    }
  }

  function drop(cancelled) {
    const { id, li, grid, tiles, own, from, order, history, grow, frame } = drag;
    cancelAnimationFrame(frame);
    if (cancelled && order.indexOf(own) !== from) {
      const at = { x: own.x + li.offsetLeft, y: own.y + li.offsetTop };
      shift(from);
      own.x = at.x - li.offsetLeft;
      own.y = at.y - li.offsetTop;
    }
    const to = drag.order.indexOf(own);
    drag = null;
    const [first] = history;
    const last = history.at(-1);
    const seconds = first && last.t > first.t ? (last.t - first.t) / 1000 : 0;
    const speed = (key) => (seconds && !cancelled ? Math.max(-1500, Math.min(1500, (last[key] - first[key]) / seconds)) : 0);
    let left = 2;
    const finish = () => {
      if (!landing) return;
      landing = null;
      for (const t of tiles) { t.mx.stop(); t.my.stop(); t.el.style.transform = ''; }
      grow.stop();
      grid.classList.remove('arranging');
      li.classList.remove('lifted');
      if (to !== from) onMove(id, to);
      else [...grid.children].forEach((el) => { el.style.order = ''; });
    };
    landing = finish;
    const done = () => { left -= 1; if (!left) finish(); };
    const { x, y } = own;
    own.mx = createMotion((v) => { own.x = v; place(own); }, x);
    own.my = createMotion((v) => { own.y = v; place(own); }, y);
    grow.to(100, { response: 0.3 });
    own.mx.to(0, { velocity: speed('x'), response: 0.34, damping: 0.86, onDone: done });
    own.my.to(0, { velocity: speed('y'), response: 0.34, damping: 0.86, onDone: done });
  }

  scroller.addEventListener('pointerdown', (e) => {
    swallowClick = false;
    if (drag || press) return forget(); // a second finger
    if (!e.isPrimary || e.button) return;
    if (landing) {
      // The page is about to be drawn again, so this press would hold a tile that is gone.
      landing();
      return;
    }
    const button = e.target.closest(`${list} [data-id]`);
    if (!button) return;
    press = { li: button.closest('li'), id: button.dataset.id, pointer: e.pointerId, x: e.clientX, y: e.clientY, timer: setTimeout(lift, HOLD) };
    pointer = e.pointerId;
  });

  addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointer) return;
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) return forget();
    if (!drag) return;
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.history.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
    while (drag.history.length > 2 && e.timeStamp - drag.history[0].t > 80) drag.history.shift();
  });
  for (const type of ['pointerup', 'pointercancel']) {
    addEventListener(type, (e) => {
      if (e.pointerId !== pointer) return;
      forget();
      if (!drag) return;
      // A finger that rested before letting go throws nothing.
      if (e.timeStamp - (drag.history.at(-1)?.t ?? 0) > 80) drag.history = [];
      // Only the click of this very press, which may or may not come.
      swallowClick = true;
      setTimeout(() => { swallowClick = false; }, 60);
      drop(type === 'pointercancel');
    });
  }
  scroller.addEventListener('scroll', () => forget(), { passive: true });
  // Safari decides about scrolling from touch events. This has to be there before the finger lands.
  scroller.addEventListener('touchmove', (e) => { if (drag && e.cancelable) e.preventDefault(); }, { passive: false });
  scroller.addEventListener('contextmenu', (e) => { if (press || drag) e.preventDefault(); });
  scroller.addEventListener('click', (e) => {
    if (!swallowClick) return;
    swallowClick = false;
    e.stopPropagation();
    e.preventDefault();
  }, true);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    forget();
    if (drag) drop(true);
    landing?.();
  });
}
