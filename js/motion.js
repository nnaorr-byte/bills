// Interruptible springs. A motion keeps its live value and velocity, so it can be
// grabbed or redirected at any moment without a jump.

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
export const prefersReducedMotion = () => reduced.matches;

export function createMotion(apply, initial = 0) {
  let value = initial;
  let velocity = 0; // units per second
  let frame = 0;
  let finish = null;

  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    finish = null;
  };

  return {
    get value() { return value; },
    stop,
    set(next) {
      stop();
      value = next;
      velocity = 0;
      apply(value);
    },
    to(target, { velocity: v = velocity, response = 0.35, damping = 1, onDone } = {}) {
      stop();
      velocity = v;
      finish = onDone;
      const omega = (2 * Math.PI) / response;
      const settle = () => {
        value = target;
        velocity = 0;
        apply(value);
        const done = finish;
        stop();
        done?.();
      };
      // Background pages get no frames; land immediately instead of hanging.
      if (reduced.matches || document.hidden) return settle();
      let last = performance.now();
      const tick = (now) => {
        // Real elapsed time, so that dropped frames never turn into slow motion.
        let dt = Math.min(Math.max(now - last, 0) / 1000, 1);
        last = now;
        while (dt > 0) {
          const step = Math.min(dt, 1 / 240);
          velocity += (-omega * omega * (value - target) - 2 * damping * omega * velocity) * step;
          value += velocity * step;
          dt -= step;
        }
        if (Math.abs(value - target) < 0.4 && Math.abs(velocity) < 8) return settle();
        apply(value);
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    },
  };
}

/** Where a flick would come to rest (Apple's exponential decay). */
export const project = (velocity, rate = 0.998) => ((velocity / 1000) * rate) / (1 - rate);

export const rubberband = (over, size, c = 0.55) => (over * size * c) / (size + c * Math.abs(over));
