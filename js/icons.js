// Two-layer glyphs: a translucent back shape (.b) with a solid front shape over it.
// The tile decides the light: white glass by day, a glowing glyph by night.
const wrap = (body) => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${body}</svg>`;
const stroke = (d, width = 2.4, cls = '') =>
  `<path class="${cls}" d="${d}" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

export const glyphs = {
  electricity: wrap(`<circle class="b" cx="12" cy="12" r="9.5"/>
    <path d="M13.1 4.3 6.9 12.7a.8.8 0 0 0 .65 1.27h3.55l-.85 5.3c-.12.77.86 1.18 1.31.550l6-8.5a.8.8 0 0 0-.65-1.26h-3.6l1.1-5.2c.16-.76-.85-1.2-1.31-.56z"/>`),
  water: wrap(`<path class="b" d="M15.7 2.6c.3-.35.8-.35 1.1 0 2.3 2.7 4 4.9 4 7.3a4.55 4.55 0 0 1-9.1 0c0-2.4 1.7-4.6 4-7.3z"/>
    <path d="M9 6.6c.3-.36.83-.36 1.13 0C13 10 15.5 12.6 15.5 15.7a5.95 5.95 0 0 1-11.9 0C3.6 12.6 6.1 10 9 6.6z"/>`),
  gas: wrap(`<path class="b" d="M11.7 2.3c.05-.6.75-.86 1.18-.44 3.3 3.2 7 6.8 7 11.74a7.9 7.9 0 0 1-15.8 0c0-2.7 1.2-4.7 2.7-6.3.4-.42 1.08-.24 1.26.31.34 1.05.86 1.75 1.56 2.09 1.26-1.7 1.9-4.1 2.1-7.4z"/>
    <path d="M11.6 11.7c.24-.32.72-.32.96 0 1.44 1.9 3.04 3.45 3.04 5.65a3.55 3.55 0 0 1-7.1 0c0-2.2 1.66-3.75 3.1-5.65z"/>`),
  internet: wrap(`${stroke('M3.3 9.7a12.6 12.6 0 0 1 17.4 0', 2.8, 'b')}${stroke('M6.9 13.5a7.45 7.45 0 0 1 10.2 0', 2.8)}<circle cx="12" cy="18" r="2.1"/>`),
  mobile: wrap(`<rect class="b" x="3.5" y="5" width="10.5" height="16.5" rx="3"/>
    <path fill-rule="evenodd" d="M12 2h5.5a3 3 0 0 1 3 3v10.5a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3zm1.5 12.9a.9.9 0 0 0 0 1.8h2.5a.9.9 0 0 0 0-1.8z"/>`),
  tv: wrap(`<rect class="b" x="2" y="4" width="20" height="13.5" rx="3.5"/>
    <path d="M10 8.2c0-.7.75-1.13 1.35-.78l4.2 2.5c.6.35.6 1.2 0 1.56l-4.2 2.5c-.6.35-1.35-.08-1.35-.78z"/><rect x="7.5" y="19.2" width="9" height="2.2" rx="1.1"/>`),
  arnona: wrap(`<path class="b" d="M5 10h3v8H5zM10.5 10h3v8h-3zM16 10h3v8h-3z"/>
    <path d="M11.1 2.7a2 2 0 0 1 1.8 0l7.3 3.7c1.4.7.9 2.8-.66 2.8H4.46C2.9 9.2 2.4 7.1 3.8 6.4zM4.2 18.3h15.6a1.45 1.45 0 0 1 0 2.9H4.2a1.45 1.45 0 0 1 0-2.9z"/>`),
  building: wrap(`<path class="b" d="M12 9h6.5A2.5 2.5 0 0 1 21 11.5v7a2.5 2.5 0 0 1-2.5 2.5H12z"/>
    <path fill-rule="evenodd" d="M6 3h6a2.5 2.5 0 0 1 2.5 2.5V21H5.5A2 2 0 0 1 3.5 19V5.5A2.5 2.5 0 0 1 6 3zm1.2 4a.95.95 0 0 0 0 1.9h3.6a.95.95 0 0 0 0-1.9zm0 4a.95.95 0 0 0 0 1.9h3.6a.95.95 0 0 0 0-1.9zm0 4a.95.95 0 0 0 0 1.9h3.6a.95.95 0 0 0 0-1.9z"/>`),
  insurance: wrap(`<path class="b" d="M11.2 2.3a2.3 2.3 0 0 1 1.6 0l6 2.2A2.3 2.3 0 0 1 20.3 6.7v5.1c0 4.7-3 8-7.4 9.8a2.3 2.3 0 0 1-1.8 0c-4.4-1.8-7.4-5.1-7.4-9.8V6.7a2.3 2.3 0 0 1 1.5-2.2z"/>${stroke('m8.3 12.1 2.6 2.6 4.9-5.2', 2.6)}`),
  subscription: wrap(`${stroke('M4 13.5a8 8 0 0 0 13.9 4.1L20 15.5M20 20v-4.5h-4.5', 2.6, 'b')}${stroke('M20 10.5A8 8 0 0 0 6.1 6.4L4 8.5M4 4v4.5h4.5', 2.6)}<circle cx="12" cy="12" r="2.2"/>`),
  other: wrap(`<path class="b" d="M8 2.5h8a3 3 0 0 1 3 3v14.6c0 .9-1 1.4-1.7.85L15.6 19.7l-2.5 1.9a1.8 1.8 0 0 1-2.2 0l-2.5-1.9-1.7 1.25C6 21.5 5 21 5 20.1V5.5a3 3 0 0 1 3-3z"/>${stroke('M9 8h6M9 12.5h6', 2.3)}`),
};

// Navigation icons: outlined at rest, the inner layer fills in when selected.
const line = (body) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icons = {
  services: line('<path class="fill" d="M3.5 17a8.5 8.5 0 1 1 17 0"/><path d="M12 17l3.6-5"/><circle cx="12" cy="17" r="1.2" fill="currentColor"/><path d="M12 5.5V4M4.9 8.8 3.8 7.8M19.1 8.8l1.1-1"/>'),
  reminders: line('<path class="fill" d="M12 3.5a5.8 5.8 0 0 0-5.8 5.8v3.3L4.7 15.4a1.1 1.1 0 0 0 1 1.6h12.6a1.1 1.1 0 0 0 1-1.6l-1.5-2.8V9.3A5.8 5.8 0 0 0 12 3.5z"/><path d="M9.8 20h4.4"/>'),
  settings: line('<path d="M3.5 7.5h8M18.5 7.5h2M3.5 16.5h2M12.5 16.5h8"/><circle class="fill" cx="15" cy="7.5" r="3"/><circle class="fill" cx="9" cy="16.5" r="3"/>'),
  plus: line('<path d="M12 5v14M5 12h14" stroke-width="2.3"/>'),
  // In right-to-left layouts "back" points right and "forward" points left.
  back: line('<path d="m9 5 7 7-7 7" stroke-width="2.2"/>'),
  forward: line('<path d="m14.5 6-6 6 6 6" stroke-width="2.2"/>'),
  light: wrap('<circle cx="12" cy="12" r="4.6"/><path class="b" d="M12 1.6a1.2 1.2 0 0 1 1.2 1.2v1.4a1.2 1.2 0 0 1-2.4 0V2.8A1.2 1.2 0 0 1 12 1.6zm0 17a1.2 1.2 0 0 1 1.2 1.2v1.4a1.2 1.2 0 0 1-2.4 0v-1.4a1.2 1.2 0 0 1 1.2-1.2zM1.6 12a1.2 1.2 0 0 1 1.2-1.2h1.4a1.2 1.2 0 0 1 0 2.4H2.8A1.2 1.2 0 0 1 1.6 12zm17 0a1.2 1.2 0 0 1 1.2-1.2h1.4a1.2 1.2 0 0 1 0 2.4h-1.4a1.2 1.2 0 0 1-1.2-1.2z"/><circle class="b" cx="5.6" cy="5.6" r="1.4"/><circle class="b" cx="18.4" cy="5.6" r="1.4"/><circle class="b" cx="5.6" cy="18.4" r="1.4"/><circle class="b" cx="18.4" cy="18.4" r="1.4"/>'),
  dark: wrap('<path d="M10.3 3.2c.7-.15 1.2.63.8 1.2a7.2 7.2 0 0 0 9.9 10.1c.6-.37 1.35.15 1.15.83A9.9 9.9 0 1 1 10.3 3.2z"/><circle class="b" cx="17.3" cy="6.3" r="1.7"/>'),
  auto: wrap('<circle class="b" cx="12" cy="12" r="9.5"/><path d="M12 2.5a9.5 9.5 0 0 1 0 19z"/>'),
};
