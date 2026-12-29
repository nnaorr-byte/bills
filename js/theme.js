// Runs before the first paint, so the page never flashes in the wrong theme.
(() => {
  const KEY = 'fixed-bills.theme';
  const BACKGROUND = { light: '#ffffff', dark: '#05060b' };
  const system = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;

  const choice = () => {
    const saved = localStorage.getItem(KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'auto';
  };
  const resolved = () => (choice() === 'auto' ? (system.matches ? 'dark' : 'light') : choice());
  const apply = () => {
    root.dataset.theme = resolved();
    document.querySelector('meta[name=theme-color]').content = BACKGROUND[resolved()];
  };

  apply();
  system.addEventListener('change', apply);

  globalThis.billsTheme = {
    choice,
    resolved,
    /** Changes the theme; `after` updates the page inside the same cross-fade. */
    set(next, after = () => {}) {
      localStorage.setItem(KEY, next);
      const change = () => { apply(); after(); };
      if (document.startViewTransition && !document.hidden) document.startViewTransition(change);
      else change();
    },
  };
})();
