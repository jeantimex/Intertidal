/// <reference types="@webgpu/types" />
// Thin WebGPU layer: bind groups are matched to WGSL declarations by variable name.

/** Shader files by name; the folders under shaders/ only organise them, so names must be unique. */
const files: Record<string, string> = {};
for (const [path, code] of Object.entries(import.meta.glob<string>('../shaders/**/*.wgsl', { query: '?raw', import: 'default', eager: true }))) {
  const name = path.split('/').at(-1)!.replace('.wgsl', ''); if (name in files) throw new Error(`Two shaders are called ${name}.wgsl`); files[name] = code;
}
const source = (names: string[]) => names.map((n) => {
  const s = files[n];
  if (s === undefined) throw new Error(`Missing shader ${n}.wgsl`);
  return s;
}).join('\n');

/** r32float textures cannot be filtered; these shader names always hold one. */
const UNFILTERABLE = new Set(['pT', 'tRock', 'tT', 'depthT', 'rockT']);

export type Resources = Record<string, GPUBuffer | GPUTextureView | GPUSampler>;
interface Slot { group: number; binding: number; name: string }
export interface Program { slots: Slot[][]; layouts: GPUBindGroupLayout[] }
export interface Kernel extends Program { pipeline: GPUComputePipeline; size: [number, number, number] }
export interface Draw extends Program { pipeline: GPURenderPipeline }

export class Gpu {
  readonly device: GPUDevice;
  readonly timestamps: boolean;
  private ids = new WeakMap<object, number>();
  private nextId = 1;
  private groups = new WeakMap<Program, Map<string, GPUBindGroup>>();
  private modules = new Map<string, GPUShaderModule>();

  private constructor(device: GPUDevice) { this.device = device; this.timestamps = device.features.has('timestamp-query'); }

  static async create(): Promise<Gpu> {
    if (!navigator.gpu) throw new Error('This browser does not support WebGPU. Try a current version of Chrome, Edge or Safari.');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('WebGPU is available, but no graphics adapter was found. Check that hardware acceleration is switched on.');
    const l = adapter.limits;
    return new Gpu(await adapter.requestDevice({
      requiredFeatures: adapter.features.has('timestamp-query') ? ['timestamp-query'] : [],
      requiredLimits: { maxBufferSize: l.maxBufferSize, maxStorageBufferBindingSize: l.maxStorageBufferBindingSize },
    }));
  }

  buffer(label: string, bytes: number, usage = 0): GPUBuffer {
    return this.device.createBuffer({ label, size: Math.ceil(bytes / 16) * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC | usage });
  }
  uniform(label: string, bytes: number): GPUBuffer { return this.device.createBuffer({ label, size: bytes, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); }

  private program(shaders: string[], stage: number) {
    const code = source(shaders); let module = this.modules.get(code);
    if (!module) { module = this.device.createShaderModule({ label: shaders.at(-1)!, code }); this.modules.set(code, module); }
    const slots: Slot[][] = []; const entries: GPUBindGroupLayoutEntry[][] = [];
    const re = /@group\((\d)\) @binding\((\d+)\) var(?:<([^>]+)>)? (\w+): ([^;]+);/g;
    for (const [, g, b, space, name, type] of code.matchAll(re)) {
      const group = +g!, binding = +b!; const e: GPUBindGroupLayoutEntry = { binding, visibility: stage };
      if (space === 'uniform') e.buffer = { type: 'uniform' };
      else if (space?.startsWith('storage')) e.buffer = { type: space.includes('read_write') ? 'storage' : 'read-only-storage' };
      else if (type === 'sampler') e.sampler = {};
      else if (type!.startsWith('texture_storage_3d')) e.storageTexture = { format: 'rgba16float', viewDimension: '3d' };
      else e.texture = { sampleType: UNFILTERABLE.has(name!) ? 'unfilterable-float' : 'float', viewDimension: type!.startsWith('texture_3d') ? '3d' : '2d' };
      (slots[group] ??= []).push({ group, binding, name: name! }); (entries[group] ??= []).push(e);
    }
    const layouts = Array.from(entries, (e, i) => this.device.createBindGroupLayout({ label: `${shaders.at(-1)}:${i}`, entries: e ?? [] }));
    return { module, slots, layouts, layout: this.device.createPipelineLayout({ bindGroupLayouts: layouts }), code };
  }

  async compute(shaders: string[], entryPoint = 'main', constants?: Record<string, number>): Promise<Kernel> {
    const p = this.program(shaders, GPUShaderStage.COMPUTE);
    const m = new RegExp(`@workgroup_size\\(([^)]+)\\) fn ${entryPoint}\\b`).exec(p.code)!; const s = m[1]!.split(',').map(Number);
    const pipeline = await this.device.createComputePipelineAsync({ label: `${shaders.at(-1)}.${entryPoint}`, layout: p.layout, compute: { module: p.module, entryPoint, constants } });
    return { pipeline, slots: p.slots, layouts: p.layouts, size: [s[0]!, s[1] ?? 1, s[2] ?? 1] };
  }

  async render(shaders: string[], targets: GPUColorTargetState[], opt: { vs?: string; fs?: string; constants?: Record<string, number>; strip?: boolean; depth?: boolean } = {}): Promise<Draw> {
    const p = this.program(opt.vs ? shaders : ['fullscreen', ...shaders], GPUShaderStage.FRAGMENT | (opt.vs ? GPUShaderStage.VERTEX : 0));
    const pipeline = await this.device.createRenderPipelineAsync({
      label: shaders.at(-1)!, layout: p.layout, vertex: { module: p.module, entryPoint: opt.vs ?? 'vs' },
      fragment: { module: p.module, entryPoint: opt.fs ?? 'main', constants: opt.constants, targets }, primitive: { topology: opt.strip ? 'triangle-strip' : 'triangle-list' },
      depthStencil: opt.depth ? { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' } : undefined,
    });
    return { pipeline, slots: p.slots, layouts: p.layouts };
  }

  private id(o: object): number { let i = this.ids.get(o); if (!i) { i = this.nextId++; this.ids.set(o, i); } return i; }

  bind(pass: GPUComputePassEncoder | GPURenderPassEncoder, prog: Program, res: Resources): void {
    let cache = this.groups.get(prog); if (!cache) { cache = new Map(); this.groups.set(prog, cache); }
    prog.slots.forEach((slots, i) => {
      const used = slots.map((s) => { const r = res[s.name]; if (!r) throw new Error(`No resource bound for "${s.name}"`); return r; });
      const key = `${i}:${used.map((r) => this.id(r)).join()}`; let g = cache.get(key);
      if (!g) { g = this.device.createBindGroup({ layout: prog.layouts[i]!, entries: slots.map((s, k) => ({ binding: s.binding, resource: used[k] instanceof GPUBuffer ? { buffer: used[k] } : used[k] as GPUTextureView })) }); cache.set(key, g); }
      pass.setBindGroup(i, g);
    });
  }

  /** Dispatch enough workgroups to cover `items` invocations. */
  run(pass: GPUComputePassEncoder, k: Kernel, res: Resources, items: readonly number[]): void {
    pass.setPipeline(k.pipeline); this.bind(pass, k, res);
    pass.dispatchWorkgroups(Math.ceil(items[0]! / k.size[0]), Math.ceil((items[1] ?? 1) / k.size[1]), Math.ceil((items[2] ?? 1) / k.size[2]));
  }
}

/** Items for kernels that index a flat list as x + y * 65536. */
export const linear = (n: number): [number, number] => [Math.min(n, 65536), Math.ceil(n / 65536)];
