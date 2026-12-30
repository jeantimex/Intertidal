/*
 * The basin demo: water from a tap runs down a chute and fills a basin. This file starts it, runs the frame loop and
 * connects mouse, keyboard and buttons.
 *
 * It opens with a camera move that follows the water. As soon as somebody drags, the camera is theirs.
 */

import { Gpu } from '../core/gpu';
import { clamp } from '../core/math';
import { Camera, type Limits, type Vec3 } from '../render/camera';
import { filmView, type View } from './film';
import { FIELD_OF_VIEW, Picture } from './picture';
import { Tank, TANK_QUALITY, type TankQualityName } from './tank';

const LIMITS: Limits = { yaw: [-Infinity, Infinity], pitch: [0.06, 1.5], distance: [0.6, 9] };
/** Steps that may be made up for in one frame. A slower computer shows slow motion instead. */
const MAX_STEPS = 8;
/** Sizes of the picture relative to the screen. Smaller ones are for slow graphics chips. */
const SCALES = [1, 0.85, 0.7, 0.55, 0.42];
/** Time between pictures in milliseconds above which the next smaller size is taken. */
const SLOW_FRAME = 21;

/** Milliseconds until the loading screen has faded, as in basin.css. */
const FADE_TIME = 600;

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = element<HTMLCanvasElement>('view');
const query = new URLSearchParams(location.search);
const isPhone = /Android|iPhone|iPad|Mobile/.test(navigator.userAgent);

/** The level of detail from the address (?detail=), or a suitable one. */
function chooseQuality(): TankQualityName {
  const asked = query.get('detail');
  return asked && asked in TANK_QUALITY ? (asked as TankQualityName) : isPhone ? 'lite' : 'high';
}

class App {
  ready = false;
  private paused = false;
  private view: View = filmView(0);
  /** The visitor's camera. Until there is one, the film runs. */
  camera?: Camera;
  private scale = 0;
  private pending = 0;
  private lastTime = 0;
  private frameTime = 12;
  private framesAtScale = 0;
  private inFlight = 0;

  constructor(
    readonly gpu: Gpu,
    readonly tank: Tank,
    readonly picture: Picture,
  ) {}

  setPaused(paused: boolean): void {
    this.paused = paused;
    element('pause').textContent = paused ? 'Play' : 'Pause';
  }

  togglePause(): void {
    this.setPaused(!this.paused);
  }

  /** Simulate a number of seconds at once and draw the result. */
  advance(seconds: number): void {
    for (let i = Math.round(seconds / this.tank.quality.dt); i > 0; i--) {
      this.tank.step();
    }
    this.draw(true);
  }

  restart(): void {
    this.tank.reset();
    this.camera = undefined;
    this.pending = 0;
  }

  /** Hand the camera over at the place where it is now. */
  takeCamera(): Camera {
    if (!this.camera) {
      const { eye, forward } = this.view;
      // Circle around the point where the view meets the height of the basin.
      const distance = clamp((eye[2] - 0.05) / -forward[2], 1, 5);
      const target = eye.map((p, i) => p + forward[i]! * distance) as Vec3;
      const pitch = Math.asin(-forward[2]);
      this.camera = new Camera({ yaw: Math.atan2(-forward[0], forward[1]), pitch, distance, target }, LIMITS);
      this.camera.fov = FIELD_OF_VIEW;
    }
    return this.camera;
  }

  private draw(waterMoved: boolean): void {
    const scale = SCALES[this.scale]! * Math.min(devicePixelRatio, 2);
    const [width, height] = [canvas.clientWidth, canvas.clientHeight].map((n) => Math.max(1, Math.round(n * scale)));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width!;
      canvas.height = height!;
    }
    this.view = this.camera ?? filmView(this.tank.time);
    this.picture.draw(this.view, waterMoved);
  }

  /** Take a smaller picture if frames keep arriving late. */
  private adapt(interval: number): void {
    if (interval > 200) {
      return; // the tab was in the background
    }
    this.frameTime += (interval - this.frameTime) * 0.05;
    this.framesAtScale++;
    if (this.frameTime > SLOW_FRAME && this.framesAtScale > 60 && this.scale < SCALES.length - 1) {
      this.scale++;
      this.framesAtScale = 0;
      this.frameTime = SLOW_FRAME * 0.8;
      this.picture.samples = 1;
      this.picture.photonSpacing = 0.006;
    }
  }

  frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    // Two pictures on their way are enough. More would only make the mouse lag.
    if (this.inFlight >= 2) {
      return;
    }
    const interval = now - this.lastTime;
    this.lastTime = now;
    this.adapt(interval);

    const { dt } = this.tank.quality;
    let steps = 0;
    if (!this.paused) {
      this.pending += Math.min(interval / 1000, 0.1);
      steps = Math.min(Math.floor(this.pending / dt), MAX_STEPS);
      this.pending = Math.min(this.pending - steps * dt, dt);
    }
    for (let i = 0; i < steps; i++) {
      this.tank.step();
    }
    this.tank.stir.strength *= 0.8;
    const cameraMoved = this.camera?.update(interval / 1000) ?? false;
    if (steps === 0 && !cameraMoved && !this.picture.isSettling && this.paused) {
      return;
    }
    this.draw(steps > 0);
    element('tap').textContent = this.tank.tapOpen ? 'Close tap' : 'Open tap';
    this.inFlight++;
    void this.gpu.device.queue.onSubmittedWorkDone().then(() => this.inFlight--);
  };
}

/** Dragging turns the camera, the wheel or two fingers zoom, and the right button stirs the water. */
function connectPointer(app: App): void {
  const pointers = new Map<number, { x: number; y: number }>();
  const spread = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a!.x - b!.x, a!.y - b!.y);
  };

  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  });
  canvas.addEventListener('pointermove', (event) => {
    const last = pointers.get(event.pointerId);
    if (!last) {
      return;
    }
    const spreadBefore = pointers.size === 2 ? spread() : 0;
    const [dx, dy] = [event.clientX - last.x, event.clientY - last.y];
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const camera = app.takeCamera();
    if (pointers.size === 2) {
      camera.zoom(spreadBefore / Math.max(spread(), 1));
    } else if (event.buttons & 2) {
      stir(app, camera, event, dx, dy);
    } else {
      camera.orbit(dx, dy);
    }
  });
  for (const type of ['pointerup', 'pointercancel'] as const) {
    canvas.addEventListener(type, (event) => pointers.delete(event.pointerId));
  }
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      app.takeCamera().zoom(Math.exp(event.deltaY * 0.0012));
    },
    { passive: false },
  );
}

/** Pull the water in the basin along with the pointer. */
function stir(app: App, camera: Camera, event: PointerEvent, dx: number, dy: number): void {
  const { clientWidth, clientHeight } = canvas;
  const aspect = clientWidth / clientHeight;
  camera.fov = 2 * Math.atan(Picture.tanHalfHeight(aspect));
  const at = (x: number, y: number) => camera.hit((x / clientWidth) * 2 - 1, 1 - (y / clientHeight) * 2, aspect, 0.04);
  const here = at(event.clientX, event.clientY);
  const before = at(event.clientX - dx, event.clientY - dy);
  if (here && before) {
    // The pointer has moved this far since the last event, about 1/60 s ago.
    const velocity = here.map((p, i) => clamp((p - before[i]!) * 60, -2.5, 2.5)) as Vec3;
    app.tank.stir = { position: here, velocity, strength: 0.5 };
  }
}

async function start(): Promise<void> {
  const message = element('message');
  try {
    const gpu = await Gpu.create();
    gpu.onCompiled = () => {
      const { requested, done } = gpu.compileProgress;
      element('bar').style.width = `${(done / requested) * 100}%`;
    };
    void gpu.device.lost.then(({ message: reason }) => fail(new Error(`The graphics device was lost. ${reason}`)));
    const tank = Tank.create(gpu, TANK_QUALITY[chooseQuality()], query.get('solver') === 'flip' ? 'flip' : 'apic');
    const picture = await Picture.create(gpu, tank, canvas);
    const app = new App(gpu, await tank, picture);
    Object.assign(window, { app }); // for the console and for tests

    connectPointer(app);
    element('pause').onclick = () => app.togglePause();
    element('restart').onclick = () => app.restart();
    element('tap').onclick = () => app.tank.toggleTap();
    addEventListener('keydown', (event) => {
      if (event.target instanceof HTMLButtonElement && event.key === ' ') {
        return; // the button handles it
      }
      const actions: Record<string, () => void> = {
        ' ': () => app.togglePause(),
        r: () => app.restart(),
        t: () => app.tank.toggleTap(),
      };
      actions[event.key.toLowerCase()]?.();
    });

    // Let the light on the plastic settle before anybody sees it.
    while (picture.isSettling) {
      app.advance(0);
      await gpu.device.queue.onSubmittedWorkDone();
    }
    app.ready = true;
    document.body.classList.remove('loading');
    // The first drop should not fall behind the loading screen.
    setTimeout(() => requestAnimationFrame(app.frame), FADE_TIME);
  } catch (error) {
    fail(error);
  }

  function fail(error: unknown): void {
    document.body.classList.add('loading', 'failed');
    message.textContent = error instanceof Error ? error.message : String(error);
  }
}

void start();
