import './style.css';
import { Camera } from './camera';
import { Gpu } from './gpu';
import { MODES, Renderer } from './renderer';
import { QUALITY, Sim, type QualityName } from './sim';
import { Timer } from './timer';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view'), status = $('status'), bar = $('bar'), stats = $('stats');
const say = (text: string, f = 0) => { status.hidden = false; status.classList.remove('error'); $('message').textContent = text; bar.style.transform = `scaleX(${f})`; };
const fail = (e: unknown) => { status.hidden = false; status.classList.add('error'); $('message').textContent = e instanceof Error ? e.message : String(e); console.error(e); };
const nextFrame = () => new Promise<number>(requestAnimationFrame);

/** Simulated seconds run before the picture appears, so the first surge is already on its way in. */
const WARMUP = 1.6;
const SEA = 0.34;

async function main(): Promise<void> {
  say('Starting WebGPU');
  const gpu = await Gpu.create(); let lost = false;
  void gpu.device.lost.then((i) => { lost = true; fail(new Error(`The graphics device stopped responding. Reload the page to restart. (${i.message || i.reason})`)); });
  gpu.device.addEventListener('uncapturederror', (e) => console.error(e.error.message));
  const context = canvas.getContext('webgpu')!; const format = navigator.gpu.getPreferredCanvasFormat(); context.configure({ device: gpu.device, format, alphaMode: 'opaque' });

  const query = new URLSearchParams(location.search); const name = query.get('quality'); let quality: QualityName = name && name in QUALITY ? name as QualityName : 'medium';
  const cam = new Camera(); const timer = new Timer(gpu, 3); say('Compiling shaders'); const renderer = await Renderer.create(gpu, format);
  let sim!: Sim; let ready = false, paused = false, speed = 0.5, scale = 0.75, acc = 0, epoch = 0;

  const fillInlet = async (id: number) => {
    const total = Math.round(WARMUP / sim.q.dt);
    while (sim.steps < total && id === epoch) { for (let i = 0; i < 12; i++) sim.step(); say('Filling the inlet', sim.steps / total); await gpu.device.queue.onSubmittedWorkDone(); await nextFrame(); }
    if (id === epoch) { status.hidden = true; ready = true; }
  };
  const load = async (q: QualityName) => {
    const id = ++epoch; ready = false; say('Carving the rock'); quality = q; await gpu.device.queue.onSubmittedWorkDone(); await renderer.bakeRock(QUALITY[q].rockVox, (f) => say('Carving the rock', f));
    if (id !== epoch) return; sim?.destroy(); const s = await Sim.create(gpu, QUALITY[q]); if (id !== epoch) { s.destroy(); return; }
    s.waveSize = +$<HTMLInputElement>('waves').value; sim = s; await fillInlet(id);
  };
  const restart = () => { if (!sim) return; const id = ++epoch; ready = false; sim.reset(); fillInlet(id).catch(fail); };

  // Controls
  const modes = $('modes'); MODES.forEach((label, i) => { const b = document.createElement('button'); b.textContent = label; b.type = 'button'; b.setAttribute('aria-pressed', String(i === 0)); b.onclick = () => setMode(i); modes.append(b); });
  const setMode = (i: number) => { renderer.mode = i; [...modes.children].forEach((b, k) => b.setAttribute('aria-pressed', String(k === i))); split.hidden = i === 0; $('split-name').textContent = MODES[i]!; };

  // Comparison divider: Beauty on the left, the chosen view on the right.
  const split = $('split');
  const setSplit = (f: number) => { renderer.split = Math.min(Math.max(f, 0), 1); split.style.left = `${renderer.split * 100}%`; split.style.setProperty('--lean', `${Math.atan(renderer.slope(innerWidth / innerHeight))}rad`); split.setAttribute('aria-valuenow', String(Math.round(renderer.split * 100))); };
  let grab: number | null = null;
  split.onpointerdown = (e) => { if (e.button !== 0) return; split.setPointerCapture(e.pointerId); grab = e.clientX - renderer.split * innerWidth; split.classList.add('dragging'); };
  split.onpointermove = (e) => { if (grab !== null) setSplit((e.clientX - grab) / innerWidth); };
  split.onpointerup = split.onpointercancel = () => { grab = null; split.classList.remove('dragging'); };
  split.ondblclick = () => setSplit(0.5);
  addEventListener('resize', () => setSplit(renderer.split)); setSplit(renderer.split);
  split.onkeydown = (e) => { const f = { ArrowLeft: renderer.split - 0.02, ArrowRight: renderer.split + 0.02, Home: 0, End: 1 }[e.key]; if (f !== undefined) { e.preventDefault(); setSplit(f); } };
  const pause = $('pause'); const setPaused = (p: boolean) => { paused = p; pause.textContent = p ? 'Play' : 'Pause'; };
  const qSel = $<HTMLSelectElement>('quality'), rSel = $<HTMLSelectElement>('resolution'), sSel = $<HTMLSelectElement>('speed'); qSel.value = quality;
  qSel.onchange = () => { load(qSel.value as QualityName).catch(fail); }; rSel.onchange = () => { scale = +rSel.value; }; sSel.onchange = () => { speed = +sSel.value; }; scale = +rSel.value; speed = +sSel.value;
  $<HTMLInputElement>('waves').oninput = (e) => { if (sim) sim.waveSize = +(e.target as HTMLInputElement).value; };
  pause.onclick = () => setPaused(!paused); $('restart').onclick = restart; $('home').onclick = () => cam.home();
  // A mouse click should not leave focus on a button, or Space would press it again instead of pausing.
  $('controls').addEventListener('click', (e) => { if (e.detail > 0 && e.target instanceof HTMLButtonElement) e.target.blur(); });
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLElement && /^(SELECT|INPUT|BUTTON)$/.test(e.target.tagName) && e.key === ' ')) return;
    if (e.key === ' ') { e.preventDefault(); setPaused(!paused); } else if (e.key >= '1' && e.key <= '4') setMode(+e.key - 1); else if (e.key === 'r') restart(); else if (e.key === 'c') cam.home(); else if (e.key === 'h') document.body.classList.toggle('bare');
  });

  // Drag orbits; right-drag or Shift-drag stirs the water.
  const touches = new Map<number, PointerEvent>(); let stirAt: { p: number[]; t: number } | null = null; let stirring = false;
  const hit = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); return cam.hit((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2, r.width / r.height, SEA); };
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); touches.set(e.pointerId, e); stirring = e.button === 2 || e.shiftKey; stirAt = null; };
  canvas.onpointermove = (e) => {
    const was = touches.get(e.pointerId); if (!was) return; const dx = e.clientX - was.clientX, dy = e.clientY - was.clientY;
    if (touches.size === 2) { const other = [...touches.values()].find((o) => o.pointerId !== e.pointerId)!; const d = (a: PointerEvent) => Math.hypot(a.clientX - other.clientX, a.clientY - other.clientY); cam.zoom(d(was) / Math.max(d(e), 1)); }
    else if (stirring) { const p = hit(e); if (p && sim) { const t = e.timeStamp / 1000; if (stirAt && t > stirAt.t) { const k = 1 / (t - stirAt.t) / Math.max(speed, 0.25); const v = [(p[0] - stirAt.p[0]!) * k, (p[1] - stirAt.p[1]!) * k]; const l = Math.hypot(v[0]!, v[1]!), m = Math.min(1, 1.5 / Math.max(l, 1e-6)); sim.stir = { p: [p[0], p[1], SEA - 0.01], v: [v[0]! * m, v[1]! * m, 0.2 * Math.min(l, 1.5)], w: 0.5 }; } stirAt = { p, t }; } }
    else cam.orbit(dx, dy); touches.set(e.pointerId, e);
  };
  canvas.onpointerup = canvas.onpointercancel = (e) => { touches.delete(e.pointerId); stirring = false; if (sim) sim.stir.w = 0; };
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); cam.zoom(Math.exp(e.deltaY * 0.001)); }, { passive: false });

  let last = performance.now(), fps = 60, shown = 0;
  const draw = (steps: number, moved: boolean) => {
    const w = Math.max(canvas.clientWidth, 1), h = Math.max(canvas.clientHeight, 1), dpr = devicePixelRatio; const cw = Math.round(w * dpr), ch = Math.round(h * dpr); if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    renderer.resize(Math.max(Math.round(cw * scale), 16), Math.max(Math.round(ch * scale), 16));
    for (let i = 0; i < steps; i++) sim.step(i === 0 ? timer.writes(0) : undefined); if (stirring) sim.stir.w *= 0.85;
    const e = gpu.device.createCommandEncoder(); if (steps || !drawn) sim.surface(e, timer.writes(1)); drawn = true;
    renderer.frame(e, sim, cam, moved, context.getCurrentTexture().createView(), [cw, ch], gpu.timestamps ? { first: timer.writes(2, 'begin') as GPURenderPassTimestampWrites, last: timer.writes(2, 'end') as GPURenderPassTimestampWrites } : undefined);
    timer.resolve(e); gpu.device.queue.submit([e.finish()]); timer.collect();
  };
  let drawn = false;
  const loop = (now: number) => {
    if (lost) return; requestAnimationFrame(loop); const dt = Math.min((now - last) / 1000, 0.1); last = now; if (!ready) { drawn = false; acc = 0; return; }
    fps += ((1 / Math.max(dt, 1e-3)) - fps) * 0.05; let steps = 0; const dts = sim.q.dt; if (!paused) { acc += dt * speed; steps = Math.min(Math.floor(acc / dts + 0.02), 4); acc = steps === 4 ? 0 : acc - steps * dts; }
    draw(steps, cam.update(dt));
    if (now - shown > 400) { shown = now; const [a, b, c] = timer.ms; stats.textContent = `${Math.round(fps)} fps · ${renderer.width}×${renderer.height}` + (gpu.timestamps ? ` · step ${a!.toFixed(1)} · surface ${b!.toFixed(1)} · render ${c!.toFixed(1)} ms` : ''); }
  };
  requestAnimationFrame(loop);
  if (import.meta.env.DEV) Object.assign(window, { app: { gpu, cam, renderer, timer, setPaused, setMode, get sim() { return sim; }, get ready() { return ready; }, advance: (seconds: number) => { for (let i = 0; i < Math.round(seconds / sim.q.dt); i++) sim.step(); drawn = false; } } });
  await load(quality);
}
main().catch(fail);
