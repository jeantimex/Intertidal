import type { Camera } from './camera';
import type { Draw, Gpu, Resources } from '../core/gpu';
import type { Sim } from '../sim/sim';
import { lightBlock, lookBlock, settings } from '../settings';
import { RockVolume } from './rock';

export const MODES = ['Beauty', 'Clay', 'Particles', 'Wetness', 'Mesh'] as const;
/** Jittered rock samples accumulated while the camera rests. */
const ROCK_SAMPLES = 24;
/** Samples the image is taken to be worth when the camera stops, so it settles instead of starting over. */
const HISTORY = 6;
/** Each frame shades one rock tile in this many (see rock.wgsl); at rest every tile still gets all its samples. */
const TURNS = 8;
const SPLIT_LEAN = Math.tan(17 * Math.PI / 180);
const HDR: GPUTextureFormat = 'rgba16float';
const halton = (i: number, b: number) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

interface Target { tex: GPUTexture; view: GPUTextureView }

export class Renderer {
  mode = 0; /** Fraction of the width, from the left, that stays Beauty when another mode is chosen. */ split = 0.36; width = 0; height = 0;
  private samples = 0; /** Camera of the last rock pass, if its image can be reused, and how many samples that image counted for. */ private prev: number[] | null = null; private carried = 0; private turn = 0; private flip = 0; private t: Record<string, Target> = {}; private rockSeen = 0; private lit = ''; /** The sun is drifting by itself: slow enough for the kept rock picture to follow. */ drifting = false; readonly rock: RockVolume;
  private readonly view: GPUBuffer; private readonly post: GPUBuffer; readonly lin: GPUSampler; private p!: Record<string, Draw>;

  private constructor(private readonly gpu: Gpu) {
    this.rock = new RockVolume(gpu); this.view = gpu.uniform('view', 304); this.post = gpu.uniform('post', 32);
    this.lin = gpu.device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', addressModeW: 'clamp-to-edge' });
  }

  /** Lean of the split line (horizontal per vertical): to the right on the left half, to the left on the right half. It swings through
   * upright in the middle, and straightens near the sides so either view can fill the screen. */
  slope(aspect: number): number { const most = 2 * aspect * Math.min(this.split, 1 - this.split); return Math.max(-most, Math.min(most, SPLIT_LEAN * Math.sin(2 * Math.PI * this.split))); }

  static async create(gpu: Gpu, format: GPUTextureFormat): Promise<Renderer> {
    const r = new Renderer(gpu); const t = (...f: GPUTextureFormat[]) => f.map((format) => ({ format }));
    const add: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } }; const over: GPUBlendState = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } };
    const base = ['common', 'view'], rock = ['rockbox', 'rockfield'], water = [...base, 'waves', ...rock, 'water'];
    const make = {
      rock: gpu.render([...base, ...rock, 'terrain', 'rock'], t(HDR, HDR, HDR, 'r32float')), water: gpu.render([...water, 'waterg'], t(HDR, 'r32float')),
      foam: gpu.render([...base, 'foam'], [{ format: HDR, blend: { color: add.color, alpha: { operation: 'max', srcFactor: 'one', dstFactor: 'one' } } }], { vs: 'vs', fs: 'fs', strip: true }), points: gpu.render([...base, 'foam'], [{ format: HDR, blend: add }], { vs: 'vs_points', fs: 'points', strip: true }),
      domes: gpu.render([...base, 'domesize', 'domes'], t(HDR), { vs: 'vs', fs: 'fs', strip: true, depth: true }),
      drops: gpu.render([...base, 'drops'], [{ format: HDR, blend: over }], { vs: 'vs', fs: 'fs', strip: true }), shade: gpu.render([...water, 'ripples', 'surf', 'waterlook', 'beauty', 'clay', 'particles', 'wetness', 'mesh', 'shade'], t(HDR)),
      downF: gpu.render(['blur'], t('r16float'), { fs: 'down' }), blurFx: gpu.render(['blur'], t('r16float'), { constants: { AXIS: 0 } }), blurFy: gpu.render(['blur'], t('r16float'), { constants: { AXIS: 1 } }),
      downB: gpu.render(['blur'], t(HDR), { fs: 'down', constants: { BRIGHT: 1 } }), blurBx: gpu.render(['blur'], t(HDR), { constants: { AXIS: 0 } }), blurBy: gpu.render(['blur'], t(HDR), { constants: { AXIS: 1 } }),
      post: gpu.render(['post'], t(format)),
    };
    r.p = Object.fromEntries(await Promise.all(Object.entries(make).map(async ([n, d]) => [n, await d]))) as Record<string, Draw>; return r;
  }

  resize(w: number, h: number): void {
    if (w === this.width && h === this.height) return; this.width = w; this.height = h; this.samples = 0; this.prev = null; Object.values(this.t).forEach((t) => t.tex.destroy()); this.t = {};
    const mk = (name: string, format: GPUTextureFormat, div = 1) => { const tex = this.gpu.device.createTexture({ label: name, size: [Math.ceil(w / div), Math.ceil(h / div)], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC }); this.t[name] = { tex, view: tex.createView() }; };
    for (const i of [0, 1]) { mk(`dry${i}`, HDR); mk(`wet${i}`, HDR); mk(`misc${i}`, HDR); mk(`rock${i}`, 'r32float'); mk(`wide${i}`, 'r16float', 4); mk(`bloom${i}`, HDR, 4); }
    mk('n', HDR); mk('depth', 'r32float'); mk('foam', HDR); mk('dome', HDR); mk('domeZ', 'depth32float'); mk('hdr', HDR);
  }

  private pass(e: GPUCommandEncoder, d: Draw, res: Resources, targets: (string | GPUTextureView)[], opt: { depth?: string; load?: boolean; indirect?: [GPUBuffer, number]; ts?: GPURenderPassTimestampWrites } = {}): void {
    const p = e.beginRenderPass({ timestampWrites: opt.ts, colorAttachments: targets.map((t) => ({ view: typeof t === 'string' ? this.t[t]!.view : t, loadOp: opt.load ? 'load' as const : 'clear' as const, storeOp: 'store' as const, clearValue: [0, 0, 0, 0] })), depthStencilAttachment: opt.depth ? { view: this.t[opt.depth]!.view, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' } : undefined });
    p.setPipeline(d.pipeline); this.gpu.bind(p, d, res); if (opt.indirect) p.drawIndirect(...opt.indirect); else p.draw(3); p.end();
  }

  frame(e: GPUCommandEncoder, sim: Sim, cam: Camera, moved: boolean, out: GPUTextureView, outSize: [number, number], ts?: { first: GPURenderPassTimestampWrites; last: GPURenderPassTimestampWrites }): void {
    const { gpu, p, t } = this; if (this.rockSeen !== this.rock.version) { this.rockSeen = this.rock.version; this.samples = 0; this.prev = null; } const light = lightBlock(settings), lit = light.join(); if (lit !== this.lit) { this.lit = lit; this.samples = 0; if (!this.drifting) this.prev = null; } if (moved) this.samples = 0; if (this.samples === 0) this.carried = this.prev ? HISTORY : 0; const px = 2 * Math.tan(cam.fov / 2) / this.height; const f0 = this.samples; const n = f0 ? 1 + Math.floor((f0 - 1) / TURNS) : 0, phase = f0 ? (f0 - 1) % TURNS : this.turn++ % TURNS; // f0 counts frames, n samples per tile
    const jitter = n ? [halton(n, 2) - 0.5, halton(n, 3) - 0.5] : [0, 0]; const rd = Math.sqrt(2.5e6 / sim.maxD);
    gpu.device.queue.writeBuffer(this.view, 0, new Float32Array([...cam.eye, sim.time, ...cam.fwd, this.mode, ...cam.right, px, ...cam.up, n, this.width, this.height, ...jitter, 0.00095 * rd * settings.foam.size, 0.85 * settings.spray.size, this.split * this.width, this.slope(this.width / this.height),
      ...(this.prev ?? [...cam.eye, 0, ...cam.fwd, 0, ...cam.right, 0, ...cam.up, 0]).with(3, this.carried).with(7, phase), ...lookBlock(settings), ...light]));
    gpu.device.queue.writeBuffer(this.post, 0, new Float32Array([...outSize, this.mode, this.split, this.slope(outSize[0] / outSize[1]), 0, 0, 0]));
    const v = (name: string) => t[name]!.view; const r: Resources = { ...sim.res, V: this.view, lin: this.lin, smp: this.lin, rockTex: this.rock.view, surfTex: sim.view(sim.surfTex), occTex: sim.view(sim.occTex), volTex: sim.view(sim.volTex) };
    if (n < ROCK_SAMPLES) { const a = this.flip, b = 1 - a; this.pass(e, p.rock!, { ...r, pDry: v(`dry${a}`), pWet: v(`wet${a}`), pMisc: v(`misc${a}`), pT: v(`rock${a}`), pN: v('n') }, [`dry${b}`, `wet${b}`, `misc${b}`, `rock${b}`]); this.flip = b; this.samples++; this.prev = [...cam.eye, 0, ...cam.fwd, 0, ...cam.right, 0, ...cam.up, 0]; }
    const f = this.flip; const draw = sim.res.draw as GPUBuffer;
    this.pass(e, p.water!, { ...r, rockT: v(`rock${f}`) }, ['n', 'depth'], { ts: ts?.first });
    this.pass(e, p.foam!, { ...r, list: sim.res.foam!, depthT: v('depth') }, ['foam'], { indirect: [draw, 16] });
    this.pass(e, p.domes!, { ...r, depthT: v('depth') }, ['dome'], { depth: 'domeZ', indirect: [draw, 48] });
    this.pass(e, p.downF!, { ...r, src: v('foam') }, ['wide0']); this.pass(e, p.blurFx!, { ...r, src: v('wide0') }, ['wide1']); this.pass(e, p.blurFy!, { ...r, src: v('wide1') }, ['wide0']);
    this.pass(e, p.shade!, { ...r, tDry: v(`dry${f}`), tWet: v(`wet${f}`), tMisc: v(`misc${f}`), tRock: v(`rock${f}`), tN: v('n'), tT: v('depth'), tFoam: v('foam'), tWide: v('wide0'), tDome: v('dome') }, ['hdr']);
    if (this.mode === 2) this.pass(e, p.points!, { ...r, list: sim.res.foam!, depthT: v('depth') }, ['hdr'], { load: true, indirect: [draw, 16] });
    this.pass(e, p.drops!, { ...r, depthT: v('depth') }, ['hdr'], { load: true, indirect: [draw, 0] });
    this.pass(e, p.downB!, { ...r, src: v('hdr') }, ['bloom0']); this.pass(e, p.blurBx!, { ...r, src: v('bloom0') }, ['bloom1']); this.pass(e, p.blurBy!, { ...r, src: v('bloom1') }, ['bloom0']);
    this.pass(e, p.post!, { hdr: v('hdr'), bloom: v('bloom0'), smp: this.lin, U: this.post }, [out], { ts: ts?.last });
  }
}
