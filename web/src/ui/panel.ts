import GUI, { type Controller } from 'lil-gui';
import { settings, type Settings } from '../settings';

/** What the panel needs from the app. */
export interface Hooks {
  views: readonly string[]; detail: string; resolution: number;
  setView(i: number): void; setDetail(name: string): void; setResolution(scale: number): void; setSpeed(v: number): void;
  togglePause(): void; restart(): void; resetCamera(): void;
}
export interface Panel { toggle(open?: boolean): void; showView(i: number): void; showPaused(p: boolean): void; showStats(text: string): void }

const icon = (path: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const PAUSE = icon('<path d="M8 5v14M16 5v14" />'), PLAY = icon('<path d="M8 5l11 7-11 7z" fill="currentColor" />');
const KEYS: [string, string][] = [['1 to 5', 'View'], ['Space', 'Play or pause'], ['R', 'Restart'], ['C', 'Reset camera'], ['S', 'Open or close panel'], ['H', 'Hide everything']];

export function createPanel(hooks: Hooks): Panel {
  const gui = new GUI({ title: 'Controls', width: 312, touchStyles: 0 }); gui.domElement.id = 'panel';
  const add = (tag: string, cls: string, to: HTMLElement) => { const e = document.createElement(tag); e.className = cls; to.append(e); return e; };
  const button = (to: HTMLElement, html: string, title: string, click: () => void) => { const b = add('button', '', to) as HTMLButtonElement; b.type = 'button'; b.innerHTML = html; b.title = title; b.onclick = click; return b; };

  const bar = add('div', 'transport', gui.$children);
  const pause = button(bar, '', '', hooks.togglePause);
  button(bar, `${icon('<path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5" />')}Restart`, 'Restart (R)', hooks.restart);
  button(bar, `${icon('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /><circle cx="12" cy="12" r="2.2" />')}Camera`, 'Reset camera (C)', hooks.resetCamera);
  const views = add('div', 'views', gui.$children); views.setAttribute('role', 'group'); views.setAttribute('aria-label', 'View');
  hooks.views.forEach((name, i) => button(views, `<span class="swatch v${i}"></span>${name}`, `${name} (${i + 1})`, () => hooks.setView(i)));

  const stats = add('p', 'stats', gui.$children);

  /** A slider for one setting. `tip` explains it; a double click on its name puts the default back. */
  const group = (title: string, parent: GUI, open = true) => { const g = parent.addFolder(title); if (!open) g.close(); return g; };
  const finish = (c: Controller, name: string, tip: string) => { c.name(name); c.$name.title = `${tip}\nDouble-click to reset.`; c.$name.addEventListener('dblclick', () => c.reset()); return c; };
  const slide = <K extends keyof Settings>(g: GUI, part: K, key: keyof Settings[K] & string, name: string, max: number, tip: string, min = 0) => finish(g.add(settings[part] as Record<string, number>, key, min, max, 0.01).decimals(2), name, tip);

  const run = group('Simulation', gui); const own = { speed: 1, detail: hooks.detail, resolution: hooks.resolution };
  run.add(own, 'detail', { Low: 'low', Medium: 'medium', High: 'high', Ultra: 'ultra' }).name('Detail').onChange(hooks.setDetail);
  run.add(own, 'resolution', { '50%': 0.5, '75%': 0.75, '100%': 1 }).name('Resolution').onChange(hooks.setResolution);
  finish(run.add(own, 'speed', 0.1, 2, 0.05).decimals(2).onChange(hooks.setSpeed), 'Speed', 'Playback speed.');
  slide(run, 'motion', 'waves', 'Wave size', 2, 'Height of the incoming waves. 0 is a calm sea.');
  slide(run, 'motion', 'apic', 'PIC to APIC', 1, 'How particles pass motion to the grid. 1 is APIC, which keeps swirls alive. 0 is PIC, which is smoother and thicker.');

  const water = group('Water', gui);
  finish(water.addColor(settings.water, 'color'), 'Base color', 'Color of deep water.');
  slide(water, 'water', 'clarity', 'Clarity', 4, 'How far you can see into the water.', 0.25);
  slide(water, 'water', 'reflections', 'Reflections', 3, 'Strength of sky and rock reflections.');
  slide(water, 'water', 'ripples', 'Ripples', 3, 'Fine ripples on the surface.');

  const white = group('Whitewater', gui);
  const birth = group('Emission', white);
  slide(birth, 'emission', 'amount', 'Amount', 3, 'How much whitewater forms.');
  slide(birth, 'emission', 'openSea', 'From open sea', 3, 'Foam drifting in with the waves.');
  slide(birth, 'emission', 'shear', 'Min. turbulence', 3, 'How turbulent water must be to foam.', 0.2);
  slide(birth, 'emission', 'speed', 'Min. speed', 3, 'How fast water must move to foam.', 0.2);
  const foam = group('Foam', white, false);
  finish(foam.addColor(settings.foam, 'color'), 'Color', 'Color of dense foam.');
  slide(foam, 'foam', 'coverage', 'Coverage', 3, 'How opaque the foam looks.');
  slide(foam, 'foam', 'size', 'Size', 2.5, 'Size of each foam speck.', 0.3);
  slide(foam, 'foam', 'bubbles', 'Bubble size', 3, 'Size of the bubbles you can see in the foam.');
  slide(foam, 'foam', 'cohesion', 'Cohesion', 8, 'How strongly thin foam draws together. High values pull it into ropes and threads.');
  slide(foam, 'foam', 'lifetime', 'Lifetime', 4, 'How long foam lasts.', 0.1);
  slide(foam, 'foam', 'spread', 'Swirl', 3, 'How strongly foam is stirred into lacy patterns.');
  const bubbles = group('Bubbles', white, false);
  slide(bubbles, 'bubbles', 'brightness', 'Brightness', 4, 'How milky bubbles make the water.');
  slide(bubbles, 'bubbles', 'rise', 'Rise speed', 3, 'How fast bubbles float up.');
  slide(bubbles, 'bubbles', 'lifetime', 'Lifetime', 4, 'How long bubbles last under water.', 0.1);
  const spray = group('Spray', white, false);
  slide(spray, 'spray', 'amount', 'Amount', 4, 'Share of whitewater thrown into the air.');
  slide(spray, 'spray', 'size', 'Droplet size', 3, 'Size of each droplet.', 0.3);
  slide(spray, 'spray', 'drag', 'Air drag', 4, 'How quickly air slows the droplets.');

  const keys = group('Shortcuts', gui, false); const dl = add('dl', '', keys.$children);
  for (const [key, what] of KEYS) { const row = add('div', '', dl); add('dt', '', row).textContent = what; add('kbd', '', add('dd', '', row)).textContent = key; }
  const own2 = { reset() { gui.controllersRecursive().forEach((c) => { if (c.property !== 'detail' && c.property !== 'resolution' && c.property !== 'reset') c.reset(); }); } };
  gui.add(own2, 'reset').name('Reset water and motion');

  if (matchMedia('(max-width: 760px)').matches) gui.close();
  // A mouse click should not leave focus on a button, or Space would press it again instead of pausing.
  const release = () => setTimeout(() => { const a = document.activeElement; if (a instanceof HTMLElement && gui.domElement.contains(a) && !a.matches('input')) a.blur(); });
  gui.domElement.addEventListener('click', (e) => { if (e.detail > 0 && !(e.target as Element).closest('select')) release(); }); gui.domElement.addEventListener('change', (e) => { if ((e.target as Element).matches('select')) release(); });

  const panel: Panel = {
    toggle: (open = gui._closed) => { gui.openAnimated(open); },
    showView: (i) => [...views.children].forEach((b, k) => b.setAttribute('aria-pressed', String(k === i))),
    showPaused: (p) => { pause.innerHTML = p ? `${PLAY}Play` : `${PAUSE}Pause`; pause.title = `${p ? 'Play' : 'Pause'} (Space)`; },
    showStats: (text) => { stats.textContent = text; },
  };
  panel.showView(0); panel.showPaused(false); return panel;
}
