/*
 * The app: it starts everything, runs the frame loop, and connects mouse, keyboard and panel to the simulation.
 *
 * On a first visit, compiling the shaders takes longest; later they come from a cache. They compile a few at a time,
 * so that the browser stays responsive (see Gpu.enqueue). Meanwhile the app bakes the rock volume, and then it runs the
 * first few simulated seconds, so the scene opens with a wave already on its way.
 *
 * After that, every frame of the browser does this:
 *   1. work out how many simulation steps the elapsed time is worth, and run them
 *   2. rebuild the surface if the particles changed
 *   3. draw if the scene changed or the rock still needs samples
 */

import { clamp } from './core/math';
import { SCENES, sceneQuality, type Scene, type SceneName } from './scene';
import { Camera } from './render/camera';
import { Census, type Counts } from './sim/census';
import { Gpu } from './core/gpu';
import { MODES, Renderer } from './render/renderer';
import { OpenSea, QUALITY, Sim, SOLVERS, type Kernels, type QualityName, type Solver } from './sim/sim';
import { FINE_SCALES, Pace, waterFrame } from './core/pace';
import { Timer } from './core/timer';
import { dayOf, settings, sunAt } from './settings';
import { createPanel } from './ui/panel';

// ---------------------------------------------------------------------------------------------------------------------
// Constants

/** Steps sent to the GPU at once while filling. The progress shown moves after each batch. */
const WARMUP_BATCH = 12;
/** Share of the loading ring that stands for compiling the shaders, when they are not ready yet. */
const COMPILE_SHARE = 0.7;
/** Height in metres of the plane on which the pointer moves when it stirs the water. */
const SEA_HEIGHT = 0.34;
/** The inlet is only a few metres wide, so waves at their physical rate look rushed. Normal speed is half of it. */
const FILM_SPEED = 0.5;
/** Seconds from sunrise to sunset when the sun moves by itself. */
const DAY_LENGTH = 60;
/** How long the notice about the Lite version stays, in milliseconds. */
const LITE_NOTICE_MS = 15_000;
/** Pixels drawn per pixel of the screen, in each direction. Without a choice, pace.ts takes care of it. */
const RESOLUTIONS = [0.5, 0.75, 1];
/**
 * Is this a phone? User-Agent Client Hints say so directly. Safari and Firefox do not have them, and that includes every
 * iPhone, so there the name of the browser has to tell. ?device=phone gives a computer the settings of a phone, for trying
 * them out.
 */
const isPhone = () => {
  if (new URLSearchParams(location.search).get('device')?.toLowerCase() === 'phone') {
    return true;
  }
  const hints = (navigator as { userAgentData?: { mobile: boolean } }).userAgentData;
  return hints?.mobile ?? /\biPhone\b|\bAndroid\b.*\bMobile\b/i.test(navigator.userAgent);
};
const phone = isPhone();
/** What visitors get without a choice in the address. The resolution is left to pace.ts then. */
const DEFAULT_DETAIL: QualityName = phone ? 'lite' : 'medium';
const DEFAULT_SOLVER: Solver = 'adaptive';
/** Screens of phones have three pixels per CSS pixel. On Lite, two are enough. */
const MOST_PIXEL_RATIO = 2;

// ---------------------------------------------------------------------------------------------------------------------
// Page elements and loading screen

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------------------------------------------------------------------------------------------------------------------
// The scene, from the address. It comes first, so that the loading screen shows the right picture at once.

const requestedScene = new URLSearchParams(location.search).get('scene') ?? '';
const sceneName = Object.hasOwn(SCENES, requestedScene) ? (requestedScene as SceneName) : 'inlet';
const scene: Scene = SCENES[sceneName];
document.querySelector<HTMLImageElement>('.backdrop')!.src = scene.picture;

const KEPT_BETWEEN_SCENES = ['solver', 'detail', 'quality', 'resolution', 'stats'];

/** Links to all scenes at the bottom of the screen. The choice of solver and detail comes along; the rest starts afresh. */
const showSceneLinks = () => {
  const links = document.createElement('nav');
  links.id = 'scenes';
  links.setAttribute('aria-label', 'Scene');
  for (const [name, { name: label }] of Object.entries(SCENES)) {
    const link = document.createElement('a');
    link.textContent = label;
    if (name === sceneName) {
      link.setAttribute('aria-current', 'page');
    }
    // The address changes while the app runs, so it is read when the link is about to be used.
    const update = () => {
      const entries = [...new URLSearchParams(location.search)];
      const kept = new URLSearchParams(entries.filter(([key]) => KEPT_BETWEEN_SCENES.includes(key)));
      if (name !== 'inlet') {
        kept.set('scene', name);
      }
      link.href = `./${kept.size ? `?${kept}` : ''}`;
    };
    update();
    link.addEventListener('pointerenter', update);
    link.addEventListener('focus', update);
    links.append(link);
  }
  document.body.append(links);
};
showSceneLinks();
const canvas = $<HTMLCanvasElement>('view');
const statusScreen = $('status');
const loadingRing = $('bar');

/** Show the loading screen. `share` is how much of all the loading is done, from 0 to 1. */
const showLoading = (text: string, share: number) => {
  document.body.classList.add('loading');
  statusScreen.classList.remove('error');
  // Only write a new text, or screen readers would read the same one again and again.
  if ($('message').textContent !== text) {
    $('message').textContent = text;
  }
  // The ring is a dashed line. Moving the dash shows more of it, and a little is always visible.
  loadingRing.style.strokeDashoffset = String(1 - Math.max(share, 0.06));
};

/** Show an error in place of the simulation. */
const showError = (error: unknown) => {
  document.body.classList.add('loading');
  statusScreen.classList.remove('previewing');
  statusScreen.classList.add('error');
  $('message').textContent = error instanceof Error ? error.message : String(error);
  console.error(error);
};

async function main(): Promise<void> {
  // -------------------------------------------------------------------------------------------------------------------
  // Graphics card and canvas

  showLoading('Starting WebGPU', 0);
  const gpu = await Gpu.create();
  let deviceLost = false;
  void gpu.device.lost.then((info) => {
    deviceLost = true;
    showError(
      new Error(`The graphics device stopped responding. Reload the page to restart. (${info.message || info.reason})`),
    );
  });
  gpu.device.addEventListener('uncapturederror', (event) => console.error(event.error.message));

  const context = canvas.getContext('webgpu')!;
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device: gpu.device, format, alphaMode: 'opaque' });

  // -------------------------------------------------------------------------------------------------------------------
  // Shareable state in the address: ?view=mesh&detail=high&resolution=100. Unknown values are ignored and defaults are
  // left out.

  const query = new URLSearchParams(location.search);
  scene.tune?.(settings);
  const diagnostics = query.get('stats') === '1';
  const requestedDetail = (query.get('detail') ?? query.get('quality') ?? '').toLowerCase(); // `quality` is the old name
  let quality: QualityName = Object.hasOwn(QUALITY, requestedDetail)
    ? (requestedDetail as QualityName)
    : DEFAULT_DETAIL;

  let solver: Solver = SOLVERS.find((name) => name === query.get('solver')?.toLowerCase()) ?? DEFAULT_SOLVER;

  const rememberInAddress = (key: string, value: string, defaultValue: string) => {
    const url = new URL(location.href);
    if (key === 'detail') {
      url.searchParams.delete('quality');
    }
    if (value === defaultValue) {
      url.searchParams.delete(key);
    } else {
      url.searchParams.set(key, value);
    }
    history.replaceState(null, '', url);
  };

  // -------------------------------------------------------------------------------------------------------------------
  // The parts of the app, and its state

  // The whole block should be in the picture, so a screen narrower than 5:4 steps back.
  const stepBack = scene.isBlock ? Math.max(1, (1.25 * innerHeight) / innerWidth) : 1;
  const camera = new Camera({ ...scene.framing, distance: scene.framing.distance * stepBack }, scene.limits);
  const timer = new Timer(gpu, 4); // simulation step, surface, picture without its rock, rock
  const pace = scene.isBlock && !phone ? new Pace(FINE_SCALES, FINE_SCALES.indexOf(1)) : new Pace();
  const census = new Census(gpu);
  // Both queue their shaders here and are waited for only where they are needed.
  const renderer = new Renderer(gpu, format, scene);
  const compilingSim = Sim.compile(gpu, scene);
  /** Shaders of each solver, from the moment it is first chosen. */
  const compilingSolvers: Partial<Record<Solver, Promise<Kernels>>> = {};
  // The first impact happens during warmup. Queue whitewater with the liquid
  // solver so even a cold shader cache produces foam from the first step.
  const compileSolver = (name: Solver) =>
    (compilingSolvers[name] ??= Promise.all([
      Sim.compileSolver(gpu, name, scene),
      Sim.compileWhitewater(gpu, name, scene),
    ]).then(([liquid, foam]) => ({ ...liquid, ...foam })));

  const compilingFirst = compileSolver(solver);
  const compilingSurface = Sim.compileSurface(gpu, scene);
  const drawingFoam = renderer.compiled.then(() => renderer.addWhitewater());

  // The ring follows the shaders until all are ready. When that takes a while, a line of text explains the wait.
  const { compileProgress } = gpu;
  const showCompiling = () =>
    showLoading(
      'Preparing the shaders for your graphics card. Only the first visit takes this long.',
      (COMPILE_SHARE * compileProgress.done) / compileProgress.requested,
    );
  gpu.onCompiled = showCompiling;
  showCompiling();
  // Fast starts go straight to the simulation. On a longer wait, let the visitor explore the inlet.
  const previewAfter = performance.now() + 1800;
  let previewAvailable = false;
  const explainWait = setTimeout(() => statusScreen.classList.add('slow'), 2500);
  let preparing = true;
  void Promise.allSettled([compilingSim, compilingFirst, compilingSurface, drawingFoam]).then(() => {
    preparing = false;
    gpu.onCompiled = undefined;
    clearTimeout(explainWait);
    statusScreen.classList.remove('slow');
  });

  let sim!: Sim;

  /** The simulation is filled and can be shown. */
  let ready = false;
  let paused = false;
  /** Simulated seconds per real second. */
  let speed = FILM_SPEED;
  /** Size of the picture relative to the screen, or 0 to leave it to `pace`. */
  let resolution = RESOLUTIONS.find((scale) => String(scale * 100) === query.get('resolution')) ?? 0;
  /** Simulated time left after the last picture, including any advance. */
  let pendingTime = 0;
  let displayOffset = 0;
  /** The surface was built for the current state at least once. */
  let surfaceBuilt = false;
  /** Goes up with every load or restart. Work that was started under an older number gives up. */
  let loadId = 0;
  /** Time of day from 0 to 1, for the moving sun. */
  let timeOfDay = 0;

  // -------------------------------------------------------------------------------------------------------------------
  // Loading

  /** Run the simulation up to the first surge, then show it. `progressFrom` is what the ring already shows. */
  const fillInlet = async (id: number, progressFrom = 0) => {
    const totalSteps = Math.round(scene.warmup(sim.solver) / sim.quality.dt);
    while (sim.steps < totalSteps && id === loadId) {
      for (let i = 0; i < WARMUP_BATCH; i++) {
        sim.step();
      }
      if (!preparing) {
        showLoading(scene.filling, progressFrom + ((1 - progressFrom) * sim.steps) / totalSteps);
      }
      // Queue completion already yields to the browser. Waiting for a repaint as well costs up to a frame per batch.
      await gpu.device.queue.onSubmittedWorkDone();
    }
    const [, surface] = await Promise.all([drawingFoam, compilingSurface]);
    if (id === loadId) {
      sim.addKernels(surface);
      surfaceBuilt = false;
      document.body.classList.remove('loading');
      pace.reset();
      gpu.inBackground = true;
      ready = true;
      wake();
      setTimeout(dropHint, 9000);
      showLiteNotice();
    }
  };

  /** Set everything up for a level of detail. */
  const load = async (name: QualityName) => {
    const id = ++loadId;
    const chosen = solver;
    ready = false;
    // On the first load, the shaders are still compiling while the rock is baked, and the ring shows those.
    const compiling = preparing;
    const showBaking = (share: number) => {
      if (!preparing) {
        showLoading('Carving the rock', compiling ? COMPILE_SHARE : 0.5 * share);
      }
    };
    showBaking(0);
    quality = name;
    await gpu.device.queue.onSubmittedWorkDone();
    await renderer.rock.bake(QUALITY[name].rockVoxel, showBaking);
    if (id === 1) {
      void renderer.compiled
        .then(() => {
          previewAvailable = true;
        })
        .catch(showError);
    }
    const kernels = { ...(await compilingSim), ...(await compileSolver(chosen)) };
    if (id !== loadId) {
      return;
    }

    // Free the old simulation first: there may not be room for two.
    sim?.destroy();
    const grid = sceneQuality(scene, chosen, QUALITY[name]);
    sim = Sim.create(gpu, kernels, grid, renderer.rock.view, renderer.linearSampler, chosen);
    await fillInlet(id, compiling ? COMPILE_SHARE : 0.5);
  };

  const restart = () => {
    if (!sim) {
      return;
    }
    const id = ++loadId;
    ready = false;
    sim.reset();
    fillInlet(id).catch(showError);
  };

  // -------------------------------------------------------------------------------------------------------------------
  // Panel

  const panel = createPanel({
    views: MODES,
    hasCaustics: !!scene.isCloseUp,
    detail: quality,
    resolution,
    solver,
    setSolver: (name) => {
      solver = name as Solver;
      rememberInAddress('solver', name, DEFAULT_SOLVER);
      load(quality).catch(showError);
    },
    setView: (index) => setMode(index),
    togglePause: () => setPaused(!paused),
    restart,
    resetCamera: () => camera.home(),
    setSpeed: (factor) => {
      speed = factor * FILM_SPEED;
    },
    setCycle: (on) => {
      renderer.drifting = on;
      if (on) {
        timeOfDay = dayOf(settings.light.direction);
      }
    },
    setDetail: (name) => {
      rememberInAddress('detail', name, DEFAULT_DETAIL);
      load(name as QualityName).catch(showError);
    },
    setResolution: (scale) => {
      resolution = scale;
      rememberInAddress('resolution', String(scale * 100), '0');
    },
  });

  /** Choose a view. Anything but Beauty is shown next to it, with a divider in between. */
  const setMode = (index: number) => {
    const name = MODES[index]!;
    renderer.mode = index;
    panel.showView(index);
    divider.hidden = index === 0;
    $('split-name').textContent = name;
    rememberInAddress('view', name.toLowerCase(), 'beauty');
  };
  const setPaused = (value: boolean) => {
    paused = value;
    panel.showPaused(value);
  };

  // -------------------------------------------------------------------------------------------------------------------
  // Divider: Beauty on the left, the chosen view on the right.

  const divider = $('split');

  /** Put the divider at a fraction of the width. The shader draws the line, so its lean must match the element's. */
  const setSplit = (fraction: number) => {
    renderer.split = Math.min(Math.max(fraction, 0), 1);
    divider.style.left = `${renderer.split * 100}%`;
    divider.style.setProperty('--lean', `${Math.atan(renderer.slope(innerWidth / innerHeight))}rad`);
    divider.setAttribute('aria-valuenow', String(Math.round(renderer.split * 100)));
  };

  /** Distance in pixels from the divider to where it was grabbed, or null while nobody holds it. */
  let grabOffset: number | null = null;
  divider.onpointerdown = (event) => {
    if (event.button !== 0) {
      return;
    }
    divider.setPointerCapture(event.pointerId);
    grabOffset = event.clientX - renderer.split * innerWidth;
    divider.classList.add('dragging');
  };
  divider.onpointermove = (event) => {
    if (grabOffset !== null) {
      setSplit((event.clientX - grabOffset) / innerWidth);
    }
  };
  divider.onpointerup = divider.onpointercancel = () => {
    grabOffset = null;
    divider.classList.remove('dragging');
  };
  divider.ondblclick = () => setSplit(0.5);
  divider.onkeydown = (event) => {
    const targets: Record<string, number> = {
      ArrowLeft: renderer.split - 0.02,
      ArrowRight: renderer.split + 0.02,
      Home: 0,
      End: 1,
    };
    const fraction = targets[event.key];
    if (fraction !== undefined) {
      event.preventDefault();
      setSplit(fraction);
    }
  };
  addEventListener('resize', () => setSplit(renderer.split)); // the lean depends on the shape of the window
  setSplit(renderer.split);

  const requestedView = MODES.findIndex((name) => name.toLowerCase() === query.get('view')?.toLowerCase());
  if (requestedView > 0) {
    setMode(requestedView);
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Hide the pointer while nobody is touching anything, and drop the hint after the first drag.

  let idleTimer = 0;
  const wake = () => {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => document.body.classList.add('idle'), 3500);
  };
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel']) {
    addEventListener(type, wake, { passive: true });
  }
  wake();

  const dropHint = () => $('hint').classList.add('gone');
  canvas.addEventListener('pointerdown', dropHint);

  // -------------------------------------------------------------------------------------------------------------------
  // On Lite, say that the finer levels look better. Once closed, the notice stays away until the page is loaded again.

  const liteNotice = $('lite');
  let liteNoticeClosed = false;
  let liteNoticeTimer = 0;
  const showLiteNotice = () => {
    const isShown = quality === 'lite' && !liteNoticeClosed;
    liteNotice.classList.toggle('gone', !isShown);
    clearTimeout(liteNoticeTimer);
    if (isShown) {
      liteNoticeTimer = window.setTimeout(() => liteNotice.classList.add('gone'), LITE_NOTICE_MS);
    }
  };
  // A phone would struggle with a finer level, so do not send its visitors to the settings.
  $('lite-advice').textContent = phone
    ? 'Open this page on a computer for the full effect.'
    : 'Choose Medium or higher in the settings for the full effect.';
  $('lite-close').onclick = () => {
    liteNoticeClosed = true;
    showLiteNotice();
    $('lite-close').blur(); // or Space would press it again instead of pausing
  };

  // -------------------------------------------------------------------------------------------------------------------
  // The light switch of the miniature. In the dark the lamp of the lighthouse shows.

  let lightsOn = !scene.isBlock || query.get('light') !== 'off';
  settings.light.night = lightsOn ? 0 : 1;
  const lightSwitch = document.createElement('button');
  const showLightSwitch = () => {
    lightSwitch.title = lightsOn ? 'Turn off the lights (L)' : 'Turn on the lights (L)';
    lightSwitch.setAttribute('aria-pressed', String(lightsOn));
  };
  const switchLights = () => {
    lightsOn = !lightsOn;
    showLightSwitch();
    rememberInAddress('light', lightsOn ? 'on' : 'off', 'on');
  };
  if (scene.isBlock) {
    lightSwitch.id = 'lights';
    lightSwitch.type = 'button';
    lightSwitch.setAttribute('aria-label', 'Room lights');
    lightSwitch.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4M8.5 14.5a6 6 0 1 1 7 0c-.6.5-.9 1-.9 1.7H9.4c0-.7-.3-1.2-.9-1.7z"/></svg>';
    lightSwitch.onclick = () => {
      switchLights();
      lightSwitch.blur(); // or Space would press it again instead of pausing
    };
    showLightSwitch();
    document.body.append(lightSwitch);
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Keyboard

  addEventListener('keydown', (event) => {
    // Leave shortcuts of the browser alone, and let Space press a button that has the focus.
    const onControl = event.target instanceof HTMLElement && /^(INPUT|BUTTON|A)$/.test(event.target.tagName);
    if (event.ctrlKey || event.metaKey || event.altKey || (onControl && event.key === ' ')) {
      return;
    }

    if (!ready && event.key !== 'c') {
      return;
    }
    if (event.key === ' ') {
      event.preventDefault();
      setPaused(!paused);
    } else if (event.key >= '1' && event.key <= '5') {
      setMode(Number(event.key) - 1);
    } else if (event.key === 'r') {
      restart();
    } else if (event.key === 'c') {
      camera.home();
    } else if (event.key === 's') {
      panel.toggle();
    } else if (event.key === 'Escape') {
      panel.toggle(false);
    } else if (event.key === 'l' && scene.isBlock) {
      switchLights();
    } else if (event.key === 'h') {
      document.body.classList.toggle('bare');
    }
  });

  // -------------------------------------------------------------------------------------------------------------------
  // Mouse and touch: a drag orbits, two fingers zoom, a right-drag or Shift-drag stirs the water.

  /** Latest event of every finger or button that is down. */
  const pointers = new Map<number, PointerEvent>();
  let stirring = false;
  /** Where the pointer last touched the water, and when, in seconds. */
  let lastStir: { point: number[]; time: number } | null = null;

  /** The point of the sea under the pointer. */
  const pointOnSea = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    return camera.hit(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((event.clientY - rect.top) / rect.height) * 2,
      rect.width / rect.height,
      SEA_HEIGHT,
    );
  };

  /** Push the water along with the pointer. */
  const stirWater = (event: PointerEvent) => {
    const point = pointOnSea(event);
    if (!point || !ready) {
      return;
    }
    const time = event.timeStamp / 1000;
    if (lastStir && time > lastStir.time) {
      // Speed of the pointer in simulated time: in slow motion the same drag is a faster push.
      const perSecond = 1 / (time - lastStir.time) / Math.max(speed, 0.25);
      const velocityX = (point[0] - lastStir.point[0]!) * perSecond;
      const velocityY = (point[1] - lastStir.point[1]!) * perSecond;
      const velocity = Math.hypot(velocityX, velocityY);
      const limit = Math.min(1, 1.5 / Math.max(velocity, 1e-6)); // at most 1.5 m/s
      sim.stir = {
        position: [point[0], point[1], SEA_HEIGHT - 0.01],
        velocity: [velocityX * limit, velocityY * limit, 0.2 * Math.min(velocity, 1.5)],
        strength: 0.5,
      };
    }
    lastStir = { point, time };
  };

  canvas.oncontextmenu = (event) => event.preventDefault();
  canvas.onpointerdown = (event) => {
    camera.beginDrag();
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, event);
    stirring = event.button === 2 || event.shiftKey;
    lastStir = null;
  };
  canvas.onpointermove = (event) => {
    const previous = pointers.get(event.pointerId);
    if (!previous) {
      return;
    }
    pointers.set(event.pointerId, event);
    if (pointers.size === 2) {
      const other = [...pointers.values()].find((pointer) => pointer.pointerId !== event.pointerId)!;
      const gap = (pointer: PointerEvent) =>
        Math.hypot(pointer.clientX - other.clientX, pointer.clientY - other.clientY);
      camera.zoom(gap(previous) / Math.max(gap(event), 1));
    } else if (stirring) {
      stirWater(event);
    } else if (pointers.size === 1) {
      camera.drag(event.clientX - previous.clientX, event.clientY - previous.clientY, event.timeStamp);
    }
  };
  const release = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId)) {
      return;
    }
    if (event.type === 'pointerup' && !stirring && pointers.size === 0) {
      camera.releaseDrag(event.timeStamp);
    }
    stirring = false;
    if (sim) {
      sim.stir.strength = 0;
    }
  };
  canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = release;
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      camera.zoom(Math.exp(event.deltaY * 0.001));
    },
    { passive: false }, // needed for preventDefault
  );

  // -------------------------------------------------------------------------------------------------------------------
  // Particle counts in the corner

  const fullNumber = new Intl.NumberFormat('en-US');
  const shortNumber = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 });
  /** When particles were last counted. */
  let countedAt = 0;
  let countsPending = false;
  const showCounts = ({ water, foam, spray }: Counts) => {
    $('total').textContent = fullNumber.format(water + foam + spray);
    $('n-water').textContent = shortNumber.format(water);
    $('n-foam').textContent = shortNumber.format(foam);
    $('n-spray').textContent = shortNumber.format(spray);
  };

  // -------------------------------------------------------------------------------------------------------------------
  // Frame loop

  /** How long the GPU has worked on the last finished frame, in milliseconds, and when it was done with it. */
  let gpuBusy = 0;
  let gpuDoneAt = 0;
  let inFlight = 0;
  // On phones, use spare redraws for refinement only while paused. During Lite playback the
  // rock can accumulate the same samples alongside water updates.
  const waterDriven = () => phone && quality === 'lite' && !paused && !renderer.drifting && speed <= FILM_SPEED;

  // Keep the preview on its own canvas so the last picture can fade over the first simulated one.
  // Pointer events go through to the usual camera controls on the canvas below.
  const startPreview = () => {
    const sea = new OpenSea(gpu, QUALITY[quality], solver);
    const layer = document.createElement('canvas');
    layer.id = 'preview';
    layer.setAttribute('aria-hidden', 'true');
    canvas.after(layer);
    const output = layer.getContext('webgpu')!;
    output.configure({ device: gpu.device, format, alphaMode: 'opaque' });
    gpu.inBackground = true;

    let busy = false;
    let last = 0;
    const frame = (now: number) => {
      // Leave room for shader compilation and the warmup. Never queue a second preview frame behind the first.
      if (busy || now - last < 1000 / 24) {
        return;
      }
      const elapsed = Math.min((now - last) / 1000, 0.1);
      last = now;
      const scale = Math.min(1, 960 / Math.max(innerWidth, innerHeight));
      const width = Math.max(16, Math.round(innerWidth * scale));
      const height = Math.max(16, Math.round(innerHeight * scale));
      if (renderer.width !== width || renderer.height !== height) {
        layer.width = width;
        layer.height = height;
        renderer.resize(width, height);
      }
      sea.advance(elapsed * FILM_SPEED);
      const encoder = gpu.device.createCommandEncoder();
      renderer.frame(encoder, sea, camera, camera.update(elapsed), output.getCurrentTexture().createView(), [
        width,
        height,
      ]);
      gpu.device.queue.submit([encoder.finish()]);
      busy = true;
      void gpu.device.queue.onSubmittedWorkDone().then(() => {
        busy = false;
        if (!ready && !statusScreen.classList.contains('error')) {
          statusScreen.classList.add('previewing');
        }
      });
    };
    const finish = () => {
      sea.destroy();
      gpu.forgetBindGroups();
      const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450;
      layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration, fill: 'forwards' }).onfinish = () => {
        output.unconfigure();
        layer.remove();
        statusScreen.classList.remove('previewing');
      };
    };
    return { frame, finish };
  };
  let preview: ReturnType<typeof startPreview> | undefined;

  // The canvas keeps its last presented picture as long as we don't acquire a new texture or resize it.
  let lastLook = '';

  /** Run any steps due. Return whether a new picture was submitted. */
  const draw = (steps: number, cameraMoved: boolean, offset: number) => {
    const begun = performance.now();
    // Fit the canvas to its place on the page, in physical pixels.
    const isSlow = !resolution && quality === 'lite';
    const pixelRatio = isSlow ? Math.min(devicePixelRatio, MOST_PIXEL_RATIO) : devicePixelRatio;
    const canvasWidth = Math.round(Math.max(canvas.clientWidth, 1) * pixelRatio);
    const canvasHeight = Math.round(Math.max(canvas.clientHeight, 1) * pixelRatio);
    const resized = canvas.width !== canvasWidth || canvas.height !== canvasHeight;
    if (resized) {
      canvas.width = canvasWidth;
      canvas.height = canvasHeight;
    }
    const scale = resolution || pace.scale;
    renderer.resize(Math.max(Math.round(canvasWidth * scale), 16), Math.max(Math.round(canvasHeight * scale), 16));
    renderer.tileSaving = pace.tileSaving;
    renderer.refinementSaving = pace.refinementSaving;

    // Each step is submitted on its own. The first one is measured.
    for (let i = 0; i < steps; i++) {
      sim.step(i === 0 ? timer.writes(0) : undefined);
    }
    // Keep the push fading at the same rate on display ticks without a simulation step.
    if (stirring) {
      sim.stir.strength *= 0.85;
    }

    // Controls and lighting can change between steps, even while paused. Resizing the internal
    // targets restarts rock refinement, which also needs frames with no simulation step.
    const look = JSON.stringify([renderer.mode, renderer.split, renderer.hasWhitewater, settings]);
    const buildSurface = steps > 0 || !surfaceBuilt || offset !== displayOffset;
    const refineOnly = renderer.refiningRock && !waterDriven() && (!phone || inFlight === 0);
    const unchanged = !buildSurface && !cameraMoved && !resized && !refineOnly && look === lastLook;
    countsPending ||= buildSurface;
    if (unchanged) {
      if (!inFlight) {
        gpuBusy = 0;
      }
      // During playback the next picture can carry the count. On pause, finish the last readback.
      if (!paused || !countsPending) {
        return false;
      }
    }

    const encoder = gpu.device.createCommandEncoder();
    if (buildSurface) {
      sim.surface(encoder, timer.writes(1), offset);
      displayOffset = offset;
      surfaceBuilt = true;
    }

    const countDue = countsPending && (paused || begun - countedAt > 150);
    const readCounts = countDue ? census.take(encoder, sim, showCounts) : undefined;
    if (readCounts) {
      countsPending = false;
      countedAt = begun;
    }
    if (unchanged) {
      if (readCounts) {
        gpu.device.queue.submit([encoder.finish()]);
        readCounts();
      }
      return false;
    }
    lastLook = look;
    const timestamps = gpu.timestamps
      ? {
          rock: timer.writes(3) as GPURenderPassTimestampWrites,
          first: timer.writes(2, 'begin') as GPURenderPassTimestampWrites,
          last: timer.writes(2, 'end') as GPURenderPassTimestampWrites,
        }
      : undefined;
    const refinement = renderer.frame(
      encoder,
      sim,
      camera,
      cameraMoved,
      context.getCurrentTexture().createView(),
      [canvasWidth, canvasHeight],
      timestamps,
    );

    timer.resolve(encoder);
    gpu.device.queue.submit([encoder.finish()]);

    // Results can only be asked for after submitting.
    // Unwritten timestamp slots retain old values. Only charge passes submitted in this picture.
    timer.collect([steps > 0, buildSurface, true, refinement !== undefined], (durations) => {
      if (refinement) {
        const [step, surface, picture, rock] = durations;
        const water = steps * (step ?? 0) + (surface ?? 0);
        pace.observeRefinement(refinement, rock ?? 0, water + (picture ?? 0));
      }
      durations.forEach((ms, i) => {
        stageTime[i] = stageTime[i]! + ms;
        samples[i] = samples[i]! + 1;
      });
      if (durations[2] !== undefined) {
        const [step, surface, picture, rock] = durations;
        sampledGpuMs += steps * (step ?? 0) + (surface ?? 0) + picture! + (rock ?? 0);
      }
    });
    readCounts?.();

    // The GPU works on one frame after the other, so it began with this one when the last was done.
    inFlight++;
    void gpu.device.queue.onSubmittedWorkDone().then(() => {
      inFlight--;
      const done = performance.now();
      if (diagnostics) {
        longestWait = Math.max(longestWait, done - begun);
      }
      gpuBusy = done - Math.max(begun, gpuDoneAt);
      gpuDoneAt = done;
    });
    return true;
  };

  let lastFrame = performance.now();
  let lastTick = lastFrame;
  let pictures = 0;
  // A picture may only refine the rock or move the camera. Count distinct water updates separately.
  let waterFrames = 0;
  let longestInterval = 0;
  let longestWait = 0;
  const stageTime = new Float64Array(4);
  const samples = new Uint32Array(4);
  let sampledGpuMs = 0;
  /** When the numbers in the panel were last changed. */
  let statsShownAt = 0;

  const showStats = (duration: number) => {
    const fps = (1000 * pictures) / duration;
    const size = `${renderer.width}×${renderer.height}`;
    let detail = size;
    let tip = '';
    if (gpu.timestamps) {
      // Average each stage only over frames that ran it. A step is timed once even when catching up.
      const stage = (i: number) => (samples[i] && !(paused && i < 2) ? (stageTime[i]! / samples[i]!).toFixed(1) : '–');
      tip = `Step ${stage(0)} · Surface ${stage(1)} ms\nRender ${stage(2)} · Rock ${stage(3)} ms`;
      if (diagnostics) {
        detail += '\n' + tip;
      } else if (samples[2]) {
        detail += `, GPU ${(sampledGpuMs / samples[2]).toFixed(1)} ms`;
      }
    }
    if (diagnostics) {
      const rate = Math.round((1000 * waterFrames) / duration);
      const state = paused ? 'paused' : `${rate} updates/s`;
      detail += `\nWater ${state} · Rock ${renderer.refiningRock ? 'refining' : 'settled'}`;
      detail += `\nMax gap ${Math.round(longestInterval)} ms · Finish ${Math.round(longestWait)} ms`;
    }
    panel.showStats(paused && !fps ? 'Paused' : `${Math.round(fps)} fps`, detail);
    panel.showGpu(tip);
    sampledGpuMs = 0;
    stageTime.fill(0);
    samples.fill(0);
  };

  const loop = (now: number) => {
    if (deviceLost) {
      return;
    }
    requestAnimationFrame(loop);

    if (diagnostics && ready && now - lastTick < 1000) {
      longestInterval = Math.max(longestInterval, now - lastTick);
    }
    lastTick = now;
    // Keep at most two pictures queued on phones. Leave the clock and camera untouched so
    // the next available frame uses elapsed time and the latest touch position.
    if (phone && ready && inFlight >= 2) {
      return;
    }
    const interval = now - lastFrame;
    // After a pause, for example in a hidden tab, do not try to catch up.
    const elapsed = Math.min((now - lastFrame) / 1000, 0.1);
    lastFrame = now;
    if (!ready) {
      if (loadId === 1 && previewAvailable && now >= previewAfter && !statusScreen.classList.contains('error')) {
        // The preview is an open sea, and a block cut out of the world has none.
        if (!preview && preparing && !scene.isBlock) {
          preview = startPreview();
        }
        preview?.frame(now);
      }
      surfaceBuilt = false;
      pendingTime = displayOffset = 0;
      pictures = 0;
      sampledGpuMs = 0;
      stageTime.fill(0);
      samples.fill(0);
      waterFrames = longestInterval = longestWait = 0;
      statsShownAt = now;
      return;
    }

    const moved = camera.update(elapsed);
    let steps = 0;
    let offset = 0;
    if (!paused) {
      const { dt } = sim.quality;
      const [step, surface, picture, rock] = timer.ms as [number, number, number, number];
      const cost = { interval, busy: gpuBusy, stepsPerSecond: speed / dt, waterDriven: waterDriven() && !moved };
      // Longer than this is a hidden tab, not a slow GPU.
      if (interval < 1000) {
        const timings = { step, surface, picture, rock: renderer.refiningRock || moved ? rock : 0 };
        pace.update(gpu.timestamps ? { ...cost, gpu: timings } : cost, !resolution);
      }
      pendingTime += elapsed * speed * pace.timeScale;
      const frame = waterFrame(pendingTime, displayOffset, dt, cost.stepsPerSecond * pace.timeScale, phone);
      steps = frame.steps;
      offset = frame.offset;
      pendingTime = frame.pending;
    }

    if (renderer.drifting && !paused) {
      timeOfDay = (timeOfDay + elapsed / DAY_LENGTH) % 1;
      Object.assign(settings.light, sunAt(timeOfDay));
    }

    // The lights fade within a second.
    const { night } = settings.light;
    const wantedNight = lightsOn ? 0 : 1;
    if (night !== wantedNight) {
      settings.light.night = clamp(night + Math.sign(wantedNight - night) * Math.min(elapsed, 0.1) * 1.3, 0, 1);
    }

    const waterChanged = steps > 0 || offset !== displayOffset;
    if (draw(steps, moved, offset)) {
      pictures++;
      if (waterChanged) {
        waterFrames++;
      }
    }
    if (preview) {
      preview.finish();
      preview = undefined;
    }

    if (now - statsShownAt > (diagnostics ? 1000 : 400)) {
      if (renderer.drifting) {
        panel.showSun();
      }
      showStats(now - statsShownAt);
      pictures = 0;
      waterFrames = longestInterval = longestWait = 0;
      statsShownAt = now;
    }
  };
  requestAnimationFrame(loop);

  // -------------------------------------------------------------------------------------------------------------------
  // For the console and for test/check.mjs. Not part of the published app.

  if (import.meta.env.MODE !== 'production') {
    Object.assign(window, {
      app: {
        settings,
        gpu,
        camera,
        renderer,
        timer,
        setPaused,
        setMode,
        /** A canvas readback needs a freshly acquired WebGPU texture, even for a still picture. */
        requestDraw: () => {
          lastLook = '';
        },
        get sim() {
          return sim;
        },
        /** Shown, and with foam. */
        get ready() {
          return ready && sim.hasWhitewater && renderer.hasWhitewater;
        },
        /** Run the simulation ahead without drawing. */
        advance: (seconds: number) => {
          for (let i = 0; i < Math.round(seconds / sim.quality.dt); i++) {
            sim.step();
          }
          surfaceBuilt = false;
        },
      },
    });
  }

  await load(quality);
}

main().catch(showError);
