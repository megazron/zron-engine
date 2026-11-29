// Small line icons drawn for the editor (24 px grid, stroke = currentColor).
const P: Record<string, string> = {
  cube: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M12 12 20 7.5M12 12v9M12 12 4 7.5"/>',
  sphere: '<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="8.5" ry="3.2"/>',
  plane: '<path d="M3 15 9 8h12l-6 7z"/>',
  empty: '<path d="M12 4v16M4 12h16"/><circle cx="12" cy="12" r="2.5"/>',
  light: '<circle cx="12" cy="10" r="4.5"/><path d="M10 17h4M10.5 20h3M12 2v1.5M4.5 10H3M21 10h-1.5M6.3 4.3l1 1M17.7 4.3l-1 1"/>',
  camera: '<rect x="3" y="7" width="13" height="10" rx="2"/><path d="m16 11 5-3v8l-5-3z"/>',
  player: '<circle cx="12" cy="6" r="2.8"/><path d="M12 9v6M8 21l4-6 4 6M7 12h10"/>',
  model: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="m8 9.5 4 2.3 4-2.3"/>',
  script: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m20 16-5-5-8 8"/>',
  audio: '<path d="M5 9v6h4l5 4V5L9 9z"/><path d="M17 9a4 4 0 0 1 0 6"/>',
  prefab: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h6v6H9z"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor"/>',
  move: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  rotate: '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v5h-5"/>',
  scale: '<rect x="4" y="11" width="9" height="9" rx="1"/><path d="M13 4h7v7M20 4l-8 8"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>',
  save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
  open: '<path d="M3 7h6l2 2h10v10H3z"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  build: '<path d="M14.5 4.5a4 4 0 0 0-5 5L4 15l5 5 5.5-5.5a4 4 0 0 0 5-5L17 12l-5-5z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17"/>',
  perf: '<path d="M3 17h3l3-8 4 10 3-6h5"/>',
  new: '<path d="M6 3h8l4 4v14H6z"/><path d="M12 11v6M9 14h6"/>',
};

export function icon(name: string, cls = ''): SVGSVGElement {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" class="${cls}">${P[name] ?? P.file}</svg>`;
  return t.content.firstElementChild as SVGSVGElement;
}
