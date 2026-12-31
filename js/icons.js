// Two-layer symbols for the theme switch: a translucent shape (.b) with a solid one over it.
const wrap = (body) => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${body}</svg>`;

// Navigation icons: outlined at rest, the inner layer fills in when selected.
const line = (body) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icons = {
  services: line('<path d="M12 3c3.6 4.300 6.500 7.300 6.500 11.200a6.500 6.500 0 0 1-13 0C5.500 10.300 8.400 7.300 12 3z"/><path class="fill" d="M5.600 13.600c2.200-1.400 4.300-1.200 6.400 0s4.200 1.300 6.400 0"/>'),
  cards: line('<rect class="fill" x="2.8" y="5" width="18.4" height="14" rx="3.2"/><path d="M2.8 10h18.4M6.5 15h3.5"/>'),
  reminders: line('<path class="fill" d="M12 3.5a5.8 5.8 0 0 0-5.8 5.8v3.3L4.7 15.4a1.1 1.1 0 0 0 1 1.6h12.6a1.1 1.1 0 0 0 1-1.6l-1.5-2.8V9.3A5.8 5.8 0 0 0 12 3.5z"/><path d="M9.8 20h4.4"/>'),
  settings: line('<path d="M3.5 7.5h8M18.5 7.5h2M3.5 16.5h2M12.5 16.5h8"/><circle class="fill" cx="15" cy="7.5" r="3"/><circle class="fill" cx="9" cy="16.5" r="3"/>'),
  show: line('<path d="M2.5 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle class="fill" cx="12" cy="12" r="3"/>'),
  hide: line('<path d="M2.5 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><path d="M4.500 19.500 19.500 4.500"/>'),
  plus: line('<path d="M12 5v14M5 12h14" stroke-width="2.3"/>'),
  // In right-to-left layouts "back" points right and "forward" points left.
  back: line('<path d="m9 5 7 7-7 7" stroke-width="2.2"/>'),
  forward: line('<path d="m14.5 6-6 6 6 6" stroke-width="2.2"/>'),
  light: wrap('<circle cx="12" cy="12" r="4.6"/><path class="b" d="M12 1.6a1.2 1.2 0 0 1 1.2 1.2v1.4a1.2 1.2 0 0 1-2.4 0V2.8A1.2 1.2 0 0 1 12 1.6zm0 17a1.2 1.2 0 0 1 1.2 1.2v1.4a1.2 1.2 0 0 1-2.4 0v-1.4a1.2 1.2 0 0 1 1.2-1.2zM1.6 12a1.2 1.2 0 0 1 1.2-1.2h1.4a1.2 1.2 0 0 1 0 2.4H2.8A1.2 1.2 0 0 1 1.6 12zm17 0a1.2 1.2 0 0 1 1.2-1.2h1.4a1.2 1.2 0 0 1 0 2.4h-1.4a1.2 1.2 0 0 1-1.2-1.2z"/><circle class="b" cx="5.6" cy="5.6" r="1.4"/><circle class="b" cx="18.4" cy="5.6" r="1.4"/><circle class="b" cx="5.6" cy="18.4" r="1.4"/><circle class="b" cx="18.4" cy="18.4" r="1.4"/>'),
  dark: wrap('<path d="M10.3 3.2c.7-.15 1.2.63.8 1.2a7.2 7.2 0 0 0 9.9 10.1c.6-.37 1.35.15 1.15.83A9.9 9.9 0 1 1 10.3 3.2z"/><circle class="b" cx="17.3" cy="6.3" r="1.7"/>'),
  auto: wrap('<circle class="b" cx="12" cy="12" r="9.5"/><path d="M12 2.5a9.5 9.5 0 0 1 0 19z"/>'),
};
