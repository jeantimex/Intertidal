/*
 * The control panel: a lil-gui panel with our own look.
 *
 * lil-gui supplies the folders, sliders and colour pickers, and writes straight into `settings`. This file adds what it
 * lacks: a row of play buttons, the view picker, a short description under every control, rows of buttons in place of
 * drop-down lists, a double click to reset, and a title bar that turns into a round gear button when the panel is closed.
 *
 * The panel does not know the simulation. Whatever is more than a number in `settings` goes through `Hooks`.
 */

import GUI, { type Controller } from 'lil-gui';
import { settings, type Settings } from '../settings';

/** What the panel needs from the app. */
export interface Hooks {
  /** Names of the views, in order. */
  views: readonly string[];
  scene: string;
  setScene(value: string): void;
  /** Level of detail and resolution to start with. A resolution of 0 is automatic. */
  detail: string;
  resolution: number;
  /** How the liquid is moved: 'apic', 'adaptive' or 'sph'. */
  solver: string;
  setSolver(name: string): void;
  setView(index: number): void;
  setDetail(name: string): void;
  /** 1 draws every pixel of the screen, 0.5 half as many in each direction, and 0 decides by itself. */
  setResolution(scale: number): void;
  /** 1 is the usual speed. */
  setSpeed(speed: number): void;
  /** Let the sun move by itself, or stop it. */
  setCycle(on: boolean): void;
  togglePause(): void;
  restart(): void;
  resetCamera(): void;
}

/** What the app can tell the panel. */
export interface Panel {
  /** Open or close; without a value, switch to the other state. */
  toggle(open?: boolean): void;
  showView(index: number): void;
  showPaused(paused: boolean): void;
  showStats(fps: string, detail: string): void;
  /** Time spent on the GPU, shown when the pointer rests on the stats. */
  showGpu(tip: string): void;
  /** Move the sun sliders to where the sun is now. */
  showSun(): void;
}

// ---------------------------------------------------------------------------------------------------------------------
// Icons and texts

const icon = (path: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const PAUSE = icon('<path d="M8 5v14M16 5v14" />');
const PLAY = icon('<path d="M8 5l11 7-11 7z" fill="currentColor" />');
const GEAR = icon(
  '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" />',
);
const CLOSE = icon('<path d="M6 6l12 12M18 6L6 18" />');

/** One line about each view, in the order of the views. */
const VIEW_TIPS = [
  'The finished picture.',
  'Plain grey, to judge shapes.',
  'Foam in mint, bubbles in blue, spray in orange.',
  'Wet rock in orange, dry rock dark. Water is bluer where deep.',
  'Rock and water as wireframes.',
];

/** Keyboard shortcuts for the list at the bottom. main.ts handles the keys. */
const KEYS: [string, string][] = [
  ['1 to 5', 'View'],
  ['Space', 'Play or pause'],
  ['R', 'Restart'],
  ['C', 'Reset camera'],
  ['S', 'Open or close panel'],
  ['H', 'Hide everything'],
];

/** Build the panel, closed, and add it to the page. */
export function createPanel(hooks: Hooks): Panel {
  const gui = new GUI({ title: 'Controls', width: 300, touchStyles: 0 });
  gui.domElement.id = 'panel';

  // -------------------------------------------------------------------------------------------------------------------
  // Helpers that build elements

  /** Create an element and put it at the end of `parent`. */
  const add = (tag: string, className: string, parent: HTMLElement) => {
    const element = document.createElement(tag);
    element.className = className;
    parent.append(element);
    return element;
  };

  const addButton = (parent: HTMLElement, html: string, title: string, onClick: () => void) => {
    const button = add('button', '', parent) as HTMLButtonElement;
    button.type = 'button';
    button.innerHTML = html;
    button.title = title;
    button.onclick = onClick;
    return button;
  };

  // -------------------------------------------------------------------------------------------------------------------
  // Title bar. It doubles as the round settings button when the panel is closed; the style sheet shows the right parts.

  gui.$title.textContent = '';
  gui.$title.title = 'Settings (S)';
  add('span', 'gear', gui.$title).innerHTML = GEAR;
  add('span', 'heading', gui.$title).textContent = 'Settings';
  const frameRate = add('span', 'rate', gui.$title);
  add('span', 'close', gui.$title).innerHTML = CLOSE;

  // -------------------------------------------------------------------------------------------------------------------
  // Play buttons and view picker

  const transport = add('div', 'transport', gui.$children);
  const pauseButton = addButton(transport, '', '', hooks.togglePause);
  addButton(
    transport,
    `${icon('<path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5" />')}Restart`,
    'Restart (R)',
    hooks.restart,
  );
  addButton(
    transport,
    `${icon('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /><circle cx="12" cy="12" r="2.2" />')}Camera`,
    'Reset camera (C)',
    hooks.resetCamera,
  );

  const viewButtons = add('div', 'views', gui.$children);
  viewButtons.setAttribute('role', 'group');
  viewButtons.setAttribute('aria-label', 'View');
  hooks.views.forEach((name, i) =>
    addButton(viewButtons, `<span class="swatch" style="--i:${i}"></span>${name}`, `${name} (${i + 1})`, () =>
      hooks.setView(i),
    ),
  );
  const viewTip = add('p', 'tip', gui.$children);
  const stats = add('p', 'stats', gui.$children);

  // -------------------------------------------------------------------------------------------------------------------
  // Helpers that build controls

  const addFolder = (title: string, parent: GUI, open = true) => {
    const folder = parent.addFolder(title);
    if (!open) {
      folder.close();
    }
    return folder;
  };

  /** Give a control its name and description. A double click on the row puts the default back. */
  const describe = (control: Controller, name: string, tip: string) => {
    control.name(name);
    add('p', 'tip', control.domElement).textContent = tip;
    control.$widget.title = 'Double-click to reset';
    control.domElement.addEventListener('dblclick', (event) => {
      // In a number field, a double click selects the text.
      if (!(event.target instanceof HTMLInputElement)) {
        control.reset();
      }
    });
    return control;
  };

  /** A slider for one number in `settings`. */
  const addSlider = <Part extends keyof Settings>(
    folder: GUI,
    part: Part,
    key: keyof Settings[Part] & string,
    name: string,
    max: number,
    tip: string,
    min = 0,
  ) => {
    const slider = folder.add(settings[part] as Record<string, number>, key, min, max, 0.01).decimals(2);
    return describe(slider, name, tip);
  };

  /**
   * A row of buttons for a setting with a few fixed values. lil-gui would show a drop-down list, so its widget is
   * emptied and filled with buttons that set the same value.
   */
  const addChoice = (
    folder: GUI,
    source: object,
    key: string,
    name: string,
    tip: string,
    values: Record<string, string | number>,
    onChoose?: (value: never) => void,
  ) => {
    const control = folder.add(source as Record<string, string | number>, key, values).name(name);
    control.domElement.classList.add('choice');
    control.$widget.replaceChildren();
    control.$widget.setAttribute('role', 'group');
    control.$widget.setAttribute('aria-label', name);

    const options = Object.entries(values).map(([label, value]) => ({
      value,
      button: addButton(control.$widget, label, `${name}: ${label}`, () => {
        if (control.getValue() !== value) {
          control.setValue(value);
        }
      }),
    }));
    const markChosen = () =>
      options.forEach(({ value, button }) => button.setAttribute('aria-pressed', String(value === control.getValue())));

    add('p', 'tip', control.domElement).textContent = tip;
    control.onChange((value: unknown) => {
      markChosen();
      onChoose?.(value as never);
    });
    markChosen();
    return control;
  };

  // The style sheet marks the controls that are not at their default.
  gui.onChange(({ controller }) =>
    controller.domElement.classList.toggle('changed', controller.getValue() !== controller.initialValue),
  );

  // -------------------------------------------------------------------------------------------------------------------
  // Controls. `appValues` holds the ones that are not part of `settings`, because lil-gui needs an object to write to.

  const simulation = addFolder('Simulation', gui);
  const appValues = {
    scene: hooks.scene,
    speed: 1,
    detail: hooks.detail,
    resolution: hooks.resolution,
    solver: hooks.solver,
  };
  // The miniature has a page of its own, with nothing to choose from.
  if (hooks.scene !== 'miniature') {
    addChoice(
      simulation,
      appValues,
      'scene',
      'Scene',
      'Reload with a different shoreline and camera.',
      { Inlet: 'inlet', Cove: 'cove', Beach: 'beach' },
      hooks.setScene,
    );
  }
  addChoice(
    simulation,
    appValues,
    'solver',
    'Solver',
    'PIC / APIC moves water on a grid. Adaptive does too, but saves particles in the deep. SPH lets particles push each other.',
    { 'PIC / APIC': 'apic', Adaptive: 'adaptive', SPH: 'sph' },
    (name: string) => {
      showSolverControls(name);
      hooks.setSolver(name);
    },
  );
  addChoice(
    simulation,
    appValues,
    'detail',
    'Detail',
    'Finer water and more particles, but slower.',
    { Lite: 'lite', Low: 'low', Medium: 'medium', High: 'high', Ultra: 'ultra' },
    hooks.setDetail,
  );
  addChoice(
    simulation,
    appValues,
    'resolution',
    'Resolution',
    'Sharpness of the picture. Auto lowers it only when the graphics chip is too slow.',
    { Auto: 0, '50%': 0.5, '75%': 0.75, '100%': 1 },
    hooks.setResolution,
  );
  describe(
    simulation.add(appValues, 'speed', 0.1, 2, 0.05).decimals(2).onChange(hooks.setSpeed),
    'Speed',
    'Playback speed of the water.',
  );
  addSlider(simulation, 'motion', 'waves', 'Wave size', 2, 'Height of the waves. 0 is a calm sea.');
  const apicControl = addSlider(
    simulation,
    'motion',
    'apic',
    'PIC to APIC',
    1,
    'High keeps swirls alive, low makes water thick and smooth.',
  );
  const sphControls = [
    addSlider(
      simulation,
      'motion',
      'stiffness',
      'Stiffness',
      8,
      'How firmly water resists being squeezed. High is slower.',
      3,
    ),
    addSlider(simulation, 'motion', 'viscosity', 'Viscosity', 100, 'High makes water thick, low lets it splash apart.'),
  ];
  /** Each solver has sliders of its own. */
  const showSolverControls = (name: string) => {
    apicControl.show(name !== 'sph');
    sphControls.forEach((control) => control.show(name === 'sph'));
  };
  showSolverControls(hooks.solver);

  const water = addFolder('Water', gui);
  describe(water.addColor(settings.water, 'color'), 'Base color', 'Color of deep water.');
  addSlider(water, 'water', 'transparency', 'Transparency', 2, 'Low is solid color, high is clear like glass.');
  addSlider(water, 'water', 'reflections', 'Reflections', 3, 'Strength of sky and rock reflections.');
  addSlider(water, 'water', 'ripples', 'Ripples', 3, 'Fine ripples on the surface.');

  if (hooks.scene === 'cove') {
    addChoice(water, settings.water, 'caustics', 'Caustics', 'Sunlight focused by waves onto submerged stones.', {
      Off: 0,
      On: 1,
    });
  }

  const sun = addFolder('Sun', gui);
  const sunCycle = { cycle: 'off' };
  const cycleChoice = addChoice(
    sun,
    sunCycle,
    'cycle',
    'Day cycle',
    'Lets the sun rise, cross the sky and set, over and over.',
    { Off: 'off', On: 'on' },
    (v: string) => hooks.setCycle(v === 'on'),
  );
  const sunPosition = [
    describe(
      sun.add(settings.light, 'direction', -180, 180, 1).decimals(0),
      'Direction',
      'Where the sun stands. 0 is straight ahead, 180 is behind you.',
    ),
    describe(
      sun.add(settings.light, 'height', 2, 85, 1).decimals(0),
      'Height',
      'Low gives long shadows and golden light.',
    ),
  ];
  // Taking hold of the sun stops its drift.
  sunPosition.forEach((slider) =>
    slider.domElement.addEventListener('pointerdown', () => {
      if (sunCycle.cycle === 'on') {
        cycleChoice.setValue('off');
      }
    }),
  );
  addSlider(sun, 'light', 'sun', 'Sunlight', 2, 'Strength of the direct sun. 0 is overcast.');
  addSlider(sun, 'light', 'sky', 'Sky light', 2, 'Soft light from the sky, which fills the shadows.', 0.1);

  const whitewater = addFolder('Whitewater', gui);
  const emission = addFolder('Emission', whitewater, false);
  addSlider(emission, 'emission', 'amount', 'Amount', 3, 'How much whitewater forms.');
  addSlider(emission, 'emission', 'openSea', 'From open sea', 3, 'Foam drifting in with the waves.');
  addSlider(emission, 'emission', 'shear', 'Min. turbulence', 3, 'How turbulent water must be to foam.', 0.2);
  addSlider(emission, 'emission', 'speed', 'Min. speed', 3, 'How fast water must move to foam.', 0.2);

  const foam = addFolder('Foam', whitewater, false);
  describe(foam.addColor(settings.foam, 'color'), 'Color', 'Color of dense foam.');
  addSlider(foam, 'foam', 'coverage', 'Coverage', 3, 'How opaque the foam looks.');
  addSlider(foam, 'foam', 'size', 'Size', 2.5, 'Size of each foam speck.', 0.3);
  addSlider(foam, 'foam', 'bubbles', 'Bubble size', 3, 'Size of the bubbles seen in the foam.');
  addSlider(foam, 'foam', 'birthRate', 'New bubbles', 3, 'How readily small bubbles appear in foam.');
  addSlider(foam, 'foam', 'seedDensity', 'Min. foam density', 1.5, 'Raise to keep the edges fine.', 0.05);
  addSlider(foam, 'foam', 'mergeRate', 'Merge rate', 3, 'How readily squeezed bubbles merge.');
  addSlider(foam, 'foam', 'largeGrowth', 'Large bubble growth', 10, 'Helps large bubbles grow in dense foam.');
  addSlider(foam, 'foam', 'cohesion', 'Cohesion', 8, 'High pulls thin foam into threads.');
  addSlider(foam, 'foam', 'lifetime', 'Lifetime', 4, 'How long foam lasts.', 0.1);
  addSlider(foam, 'foam', 'spread', 'Swirl', 3, 'How much foam is stirred into lace.');

  const bubbles = addFolder('Bubbles', whitewater, false);
  addSlider(bubbles, 'bubbles', 'brightness', 'Brightness', 4, 'How milky bubbles make the water.');
  addSlider(bubbles, 'bubbles', 'rise', 'Rise speed', 3, 'How fast bubbles float up.');
  addSlider(bubbles, 'bubbles', 'lifetime', 'Lifetime', 4, 'How long bubbles last under water.', 0.1);

  const spray = addFolder('Spray', whitewater, false);
  addSlider(spray, 'spray', 'amount', 'Amount', 4, 'How many fine droplets splashes throw up.');
  addSlider(spray, 'spray', 'size', 'Droplet size', 3, 'Size of each droplet.', 0.3);
  addSlider(spray, 'spray', 'drag', 'Air drag', 4, 'How quickly air slows the droplets.');

  const shortcuts = addFolder('Shortcuts', gui, false);
  const shortcutList = add('dl', '', shortcuts.$children);
  for (const [key, action] of KEYS) {
    const row = add('div', '', shortcutList);
    add('dt', '', row).textContent = action;
    add('kbd', '', add('dd', '', row)).textContent = key;
  }
  // lil-gui makes a button out of a function. The solver, detail and resolution stay: changing them starts over or
  // changes the speed.
  const actions = {
    reset() {
      const kept = ['scene', 'solver', 'detail', 'resolution', 'reset'];
      for (const control of gui.controllersRecursive()) {
        if (!kept.includes(control.property)) {
          control.reset();
        }
      }
    },
  };
  gui.add(actions, 'reset').name('Reset all');
  add('p', 'tip', gui.$children).textContent = 'Puts every slider and color back to its default.';

  gui.close();

  // -------------------------------------------------------------------------------------------------------------------
  // Focus. A mouse click should not leave focus on a button, or Space would press it again instead of pausing.

  gui.domElement.addEventListener('click', (event) => {
    // `detail` counts mouse clicks. It is 0 when a key pressed the button, and then the focus must stay.
    if (event.detail === 0) {
      return;
    }
    setTimeout(() => {
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && gui.domElement.contains(focused) && !focused.matches('input')) {
        focused.blur();
      }
    });
  });

  // -------------------------------------------------------------------------------------------------------------------
  // What the app can change

  const panel: Panel = {
    toggle: (open = gui._closed) => {
      if (open === gui._closed) {
        gui.openAnimated(open);
      }
    },
    showView: (index) => {
      [...viewButtons.children].forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
      viewTip.textContent = VIEW_TIPS[index]!;
    },
    showPaused: (paused) => {
      pauseButton.innerHTML = paused ? `${PLAY}Play` : `${PAUSE}Pause`;
      pauseButton.title = `${paused ? 'Play' : 'Pause'} (Space)`;
    },
    showStats: (fps, detail) => {
      frameRate.textContent = fps;
      stats.textContent = detail;
    },
    showGpu: (tip) => {
      stats.title = tip;
    },
    showSun: () => sunPosition.forEach((slider) => slider.updateDisplay()),
  };
  panel.showView(0);
  panel.showPaused(false);
  return panel;
}
