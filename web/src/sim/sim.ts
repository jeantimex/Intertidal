import { Gpu, linear, type Kernel, type Resources } from '../core/gpu';
import { motionBlock, settings } from '../settings';
import { START_TIME, writeWaves } from './waves';

export const DOMAIN = [2.076, 1.74, 0.876] as const;
/** `dt` is chosen so a 60 Hz display at the film's half speed gets a whole number of steps. */
export interface Quality { dx: number; dt: number; particles: number; diffuse: number; sweeps: number; rockVox: number }
export const QUALITY = {
  low: { dx: 0.016, dt: 1 / 120, particles: 0.8e6, diffuse: 0.7e6, sweeps: 22, rockVox: 0.0075 },
  medium: { dx: 0.012, dt: 1 / 120, particles: 1.9e6, diffuse: 1.4e6, sweeps: 28, rockVox: 0.005 },
  high: { dx: 0.0095, dt: 1 / 240, particles: 3.7e6, diffuse: 2.0e6, sweeps: 36, rockVox: 0.005 },
  ultra: { dx: 0.008, dt: 1 / 240, particles: 6.0e6, diffuse: 2.6e6, sweeps: 44, rockVox: 0.005 },
} satisfies Record<string, Quality>;
export type QualityName = keyof typeof QUALITY;

/** The real-time grid is coarser than the film's and damps waves more; this makes up for it. */
const GAIN = 1.25;
const SORT_EVERY = 12;
const PARAMS_BYTES = 704, POS_BYTES = 16, MOTION_BYTES = 48, ROW_BYTES = 36, DIFFUSE_BYTES = 32, MAX_DROPS = 400_000, MAX_DOMES = 300_000;

type Vec3 = [number, number, number];

/** APIC liquid with cut-cell rock and a free-surface pressure solve, plus foam, spray and bubbles. */
export class Sim {
  readonly n: Vec3; readonly rn: Vec3; readonly wn: Vec3; readonly fn: [number, number];
  readonly vox: number; readonly maxP: number; readonly maxD: number;
  readonly res: Resources = {};
  readonly surfTex: GPUTexture; readonly occTex: GPUTexture; readonly volTex: GPUTexture;
  private readonly bins: number;
  /** Relaxation factor and colour of each half sweep. */
  private readonly sweeps: GPUBuffer[];
  time = START_TIME; steps = 0;
  /** Stirring force: position, velocity, strength. */
  stir = { p: [0, 0, 0], v: [0, 0, 0], w: 0 };
  private k!: Record<string, Kernel>;
  private readonly block = new ArrayBuffer(PARAMS_BYTES); private readonly f = new Float32Array(this.block); private readonly u = new Uint32Array(this.block);
  private readonly owned: (GPUBuffer | GPUTexture)[] = [];

  private constructor(private readonly gpu: Gpu, readonly q: Quality) {
    const { dx } = q; const cells = (h: number) => DOMAIN.map((d) => Math.ceil(d / h - 1e-3)) as Vec3;
    this.n = cells(dx); this.vox = dx / 2; this.rn = this.n.map((v) => v * 2) as Vec3; this.rn[0] = Math.ceil(this.rn[0] / 128) * 128;
    this.wn = this.n.map((v) => Math.ceil(v / 2)) as Vec3; const cell = 0.006; this.fn = [Math.ceil(DOMAIN[0] / cell), Math.ceil(DOMAIN[1] / cell)];
    this.maxP = Math.ceil(q.particles / 65536) * 65536; this.maxD = Math.ceil(q.diffuse / 65536) * 65536;
    this.u.set([...this.n, this.maxP, ...this.rn, this.maxD, ...this.wn, 0, ...this.fn]); this.f.set([cell, dx, q.dt, 1 / dx, this.vox, 0], 14);

    const N = this.n[0] * this.n[1] * this.n[2], R = this.rn[0] * this.rn[1] * this.rn[2], W = this.wn[0] * this.wn[1] * this.wn[2], A = this.fn[0] * this.fn[1];
    const buf = (name: string, bytes: number, usage = 0) => { const b = gpu.buffer(name, bytes, usage); this.owned.push(b); this.res[name] = b; };
    const P = gpu.uniform('params', PARAMS_BYTES); this.owned.push(P); this.res.P = P;
    buf('pos', this.maxP * POS_BYTES); buf('mom', this.maxP * MOTION_BYTES); buf('dead', (this.maxP + 4) * 4); buf('pos2', this.maxP * POS_BYTES); buf('mom2', this.maxP * MOTION_BYTES); this.bins = this.n.reduce((a, v) => a * Math.ceil(v / 4), 1) + 1; const sums = Math.ceil(this.bins / 256); buf('bins', Math.ceil(sums / 4) * 4096); buf('sums', Math.ceil(sums / 4) * 16); buf('dif', this.maxD * DIFFUSE_BYTES);
    buf('grid', N * 24); buf('count', N * 4); buf('fill', N * 4); buf('solid', N * 4); buf('F', N * 16); buf('vel', N * 16);
    buf('act', N * 4); buf('R', N * 4); buf('rows', Math.ceil(N / 4) * 2 * ROW_BYTES); buf('cnt', 16); buf('args', 32, GPUBufferUsage.INDIRECT); buf('S', 16);
    buf('acc', (A + W) * 4); buf('raft', A * 4); buf('wide', A * 4); buf('pull', A * 4); buf('spot', A * 16); buf('wet', W * 4); buf('head', 16);
    buf('dens', R * 4); buf('surf', R * 4); buf('surf2', R * 4); buf('packed', R * 2);
    const B = this.rn.reduce((a, v) => a * Math.ceil(v / 8), 1); buf('wetNow', B * 4); buf('wetWas', B * 4); buf('blockList', B * 4); buf('blockArgs', 16, GPUBufferUsage.INDIRECT);
    buf('drops', MAX_DROPS * 32); buf('foam', this.maxD * 4); buf('domes', MAX_DOMES * 4); buf('draw', 64, GPUBufferUsage.INDIRECT);
    const tex = (label: string, size: Vec3, format: GPUTextureFormat, usage: number) => { const t = gpu.device.createTexture({ label, size, dimension: '3d', format, usage: usage | GPUTextureUsage.TEXTURE_BINDING }); this.owned.push(t); return t; };
    this.surfTex = tex('surface', this.rn, 'r16float', GPUTextureUsage.COPY_DST); this.occTex = tex('occupancy', this.rn.map((v) => Math.ceil(v / 8)) as Vec3, 'rgba16float', GPUTextureUsage.STORAGE_BINDING);
    this.sweeps = Array.from({ length: q.sweeps * 2 }, (_, i) => { const b = gpu.uniform('sweep', 16); const d = new DataView(new ArrayBuffer(16)); d.setFloat32(0, 1.8, true); d.setUint32(4, i % 2, true); gpu.device.queue.writeBuffer(b, 0, d.buffer); this.owned.push(b); return b; });
    this.volTex = tex('volume', this.wn, 'rgba16float', GPUTextureUsage.STORAGE_BINDING);
  }

  static async create(gpu: Gpu, q: Quality, rock: GPUTextureView, lin: GPUSampler): Promise<Sim> {
    const need = Math.ceil(q.particles / 65536) * 65536 * MOTION_BYTES;
    if (need > gpu.device.limits.maxStorageBufferBindingSize) throw new Error('This graphics card does not allow buffers large enough for this quality level. Choose a lower one.');
    const s = new Sim(gpu, q); const c = (shaders: string[], entry?: string, constants?: Record<string, number>) => gpu.compute(['common', ...shaders], entry, constants);
    const make = {
      field: c(['rockbox', 'solidgrid'], 'sample_field'), sblur: c(['solidblur'], 'blur'), faces: c(['solidface'], 'faces'),
      reset: c(['waves', 'seed'], 'reset'), init: c(['waves', 'seed'], 'main', { INIT: 1 }), seed: c(['waves', 'seed']),
      tally: c(['sort'], 'tally'), blockSum: c(['sort'], 'block_sum'), scan: c(['sort'], 'scan'), spread: c(['sort'], 'spread'), freeCount: c(['sort'], 'free_count'), place: c(['sort'], 'place'),
      p2g: c(['p2g']), fill: c(['fill']), level: c(['waves', 'level']), grid: c(['waves', 'gridupdate']), matrix: c(['matrix']), args: c(['args']),
      sor: c(['sor']), project: c(['project']),
      g2p: c(['waves', 'gather', 'g2p']), emit: c(['waves', 'emit']), scatter: c(['domesize', 'scatter']), raft: c(['raft']), across: c(['cohere'], 'across'), cohere: c(['cohere']), diffuse: c(['gather', 'domesize', 'diffuse']), volume: c(['volume']),
      splat: c(['splat']), mark: c(['blocks'], 'mark'), list: c(['blocks'], 'list'), resolve: c(['block', 'resolve']), blur: c(['block', 'surfblur']), pack: c(['block', 'surfpack']), occ: c(['occupancy']), liquid: c(['waves', 'domesize', 'compact'], 'liquid'), white: c(['waves', 'domesize', 'compact'], 'white'),
    };
    s.k = Object.fromEntries(await Promise.all(Object.entries(make).map(async ([name, k]) => [name, await k]))) as Record<string, Kernel>;
    s.upload(); const e = gpu.device.createCommandEncoder(); const pass = e.beginComputePass(); const r = s.res;
    gpu.run(pass, s.k.field!, { ...r, A: r.solid!, rockTex: rock, lin }, s.n);
    gpu.run(pass, s.k.sblur!, { ...r, A: r.solid!, B: r.fill! }, s.n); gpu.run(pass, s.k.sblur!, { ...r, A: r.fill!, B: r.solid! }, s.n);
    gpu.run(pass, s.k.faces!, { ...r, A: r.solid! }, s.n); pass.end(); gpu.device.queue.submit([e.finish()]); s.reset(); return s;
  }

  get level(): GPUBuffer { return this.res.S as GPUBuffer; }

  private upload(): void {
    writeWaves(this.f, this.time, settings.motion.waves * GAIN, settings.emission.amount); this.f.set(motionBlock(settings), 160); this.u[11] = this.steps; this.f[19] = this.time;
    this.f.set([...this.stir.p, 0.07, ...this.stir.v, this.stir.w], 24); this.gpu.device.queue.writeBuffer(this.res.P as GPUBuffer, 0, this.block);
  }

  /** Back to calm water, just before the first surge. */
  reset(): void {
    this.time = START_TIME; this.steps = 0; this.upload(); const e = this.gpu.device.createCommandEncoder();
    for (const b of ['dif', 'R', 'S', 'raft', 'wet', 'head', 'count']) e.clearBuffer(this.res[b] as GPUBuffer);
    const p = e.beginComputePass(); this.gpu.run(p, this.k.reset!, this.res, linear(this.maxP)); this.gpu.run(p, this.k.init!, this.res, this.n); p.end(); this.gpu.device.queue.submit([e.finish()]);
  }

  /** Reorder particles in memory by position. */
  private sort(e: GPUCommandEncoder): void {
    const { gpu, k, res: r } = this; e.clearBuffer(r.bins as GPUBuffer); const p = e.beginComputePass(); const parts = linear(this.maxP); const sums = [Math.ceil(this.bins / 1024) * 4];
    gpu.run(p, k.tally!, r, parts); gpu.run(p, k.blockSum!, r, sums); gpu.run(p, k.scan!, r, [1]); gpu.run(p, k.spread!, r, sums); gpu.run(p, k.freeCount!, r, [1]); gpu.run(p, k.place!, r, parts); p.end();
    [r.pos, r.pos2, r.mom, r.mom2] = [r.pos2!, r.pos!, r.mom2!, r.mom!];
  }

  step(timestampWrites?: GPUComputePassTimestampWrites): void {
    const { gpu, k, res: r, n } = this; this.upload(); const e = gpu.device.createCommandEncoder(); const parts = linear(this.maxP), dif = linear(this.maxD);
    if (this.steps % SORT_EVERY === 0) this.sort(e);
    for (const b of ['grid', 'count', 'cnt', 'acc', 'spot']) e.clearBuffer(r[b] as GPUBuffer);
    const p = e.beginComputePass({ timestampWrites }); const go = (name: string, items: readonly number[]) => gpu.run(p, k[name]!, r, items);
    go('p2g', parts); go('fill', n); go('level', [60]); go('grid', n); go('matrix', n); go('args', [1]);
    p.setPipeline(k.sor!.pipeline); this.sweeps.forEach((W, i) => { gpu.bind(p, k.sor!, { ...r, W }); p.dispatchWorkgroupsIndirect(r.args as GPUBuffer, i % 2 * 16); });
    go('project', n); go('g2p', parts); go('seed', n); go('emit', parts); go('scatter', dif); go('raft', this.fn); go('across', this.fn); go('cohere', this.fn); go('diffuse', dif); gpu.run(p, k.volume!, { ...r, tex: this.view(this.volTex) }, this.wn);
    p.end(); gpu.device.queue.submit([e.finish()]); this.steps++; this.time += this.q.dt;
  }

  /** Build the render surface and the droplet and foam lists from the current state. */
  surface(e: GPUCommandEncoder, timestampWrites?: GPUComputePassTimestampWrites): void {
    const { gpu, k, res: r, rn } = this; this.upload(); e.clearBuffer(r.dens as GPUBuffer); gpu.device.queue.writeBuffer(r.draw as GPUBuffer, 0, new Uint32Array([4, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 4, 0, 0, 0]));
    gpu.device.queue.writeBuffer(r.blockArgs as GPUBuffer, 0, new Uint32Array([0, 2, 1, 0])); const all = [this.occTex.width, this.occTex.height, this.occTex.depthOrArrayLayers];
    const p = e.beginComputePass({ timestampWrites }); const listed = (kernel: Kernel, res: Resources) => { p.setPipeline(kernel.pipeline); gpu.bind(p, kernel, res); p.dispatchWorkgroupsIndirect(r.blockArgs as GPUBuffer, 0); };
    gpu.run(p, k.splat!, r, linear(this.maxP)); gpu.run(p, k.mark!, r, all); gpu.run(p, k.list!, r, all); listed(k.resolve!, r); listed(k.blur!, { ...r, a: r.surf!, b: r.surf2! }); listed(k.pack!, { ...r, a: r.surf2!, b: r.surf! });
    gpu.run(p, k.occ!, { ...r, a: r.surf!, tex: this.view(this.occTex) }, all);
    gpu.run(p, k.liquid!, r, linear(this.maxP)); gpu.run(p, k.white!, r, linear(this.maxD)); p.end();
    e.copyBufferToTexture({ buffer: r.packed as GPUBuffer, bytesPerRow: rn[0] * 2, rowsPerImage: rn[1] }, { texture: this.surfTex }, [Math.min(this.n[0] * 2 + 8, rn[0]), rn[1], rn[2]]); // the rest of each row is padding
  }

  private views = new WeakMap<GPUTexture, GPUTextureView>();
  view(t: GPUTexture): GPUTextureView { let v = this.views.get(t); if (!v) { v = t.createView(); this.views.set(t, v); } return v; }

  destroy(): void { this.owned.forEach((o) => o.destroy()); }
}
