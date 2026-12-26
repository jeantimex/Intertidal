import type { Gpu } from '../core/gpu';

/** Region covered by the volume. Keep in step with shaders/rock/rockbox.wgsl. */
const ROCK_ORG = [-0.92, -0.30, 0.0], ROCK_SIZE = [3.84, 3.60, 0.96] as const;

/** Signed distance to the rock in a 3D texture. The renderer and the solver both read this one, so they cannot disagree. */
export class RockVolume {
  tex?: GPUTexture; view!: GPUTextureView; size: [number, number, number] = [0, 0, 0]; vox = 0; /** Goes up with every new bake. */ version = 0;
  constructor(private readonly gpu: Gpu) {}

  /** Bake at the given voxel size, a few slices per submission. Does nothing if that size is already there. */
  async bake(vox: number, progress: (f: number) => void): Promise<void> {
    if (vox === this.vox) return; const { gpu } = this; const size = ROCK_SIZE.map((s) => Math.round(s / vox)) as [number, number, number]; const slab = 8;
    const shape = ['common', 'terrain', 'bake'], strides = [16, 8, 4, 2, 1, 1];
    const sides = [1, -1].map((SIDE) => ['seed', 'limit'].map((k) => gpu.compute(['clearance'], k, { SIDE })));
    const [field, settle, seedOut, limitOut, seedIn, limitIn, ...spread] = await Promise.all([gpu.compute(shape, 'rock'), gpu.compute(shape, 'settle'), ...sides.flat(), ...strides.map((STRIDE) => gpu.compute(['clearance'], 'spread', { STRIDE }))]);
    const area = size[0] * size[1], half = size.map((n) => n / 2); const S = gpu.uniform('slab', 32), packed = gpu.buffer('slab', area * slab * 2), raw = gpu.buffer('raw', area * slab * 4), below = gpu.buffer('below', area * 4);
    const near = [0, 1].map((i) => gpu.buffer(`clearance${i}`, area * size[2] / 2)) as [GPUBuffer, GPUBuffer];
    const tex = gpu.device.createTexture({ label: 'rock', size, dimension: '3d', format: 'r16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC }); const rockTex = tex.createView();
    const data = new ArrayBuffer(32); new Float32Array(data).set([...ROCK_ORG, vox]); const u = new Uint32Array(data); u.set(size, 4);
    const sweep = async (from: number, work: (p: GPUComputePassEncoder) => void) => {
      for (let z = 0; z < size[2]; z += slab) {
        u[7] = z; gpu.device.queue.writeBuffer(S, 0, data); const e = gpu.device.createCommandEncoder(); const p = e.beginComputePass(); work(p); p.end();
        e.copyBufferToTexture({ buffer: packed, bytesPerRow: size[0] * 2, rowsPerImage: size[1] }, { texture: tex, origin: [0, 0, z] }, [size[0], size[1], slab]); gpu.device.queue.submit([e.finish()]);
        if (z % 32 === 0) { await gpu.device.queue.onSubmittedWorkDone(); progress(from + z / size[2] * (from ? 0.1 : 0.8)); }
      }
    };
    await sweep(0, (p) => { const r = { S, raw, below, packed }; gpu.run(p, field, r, [size[0], size[1], slab]); gpu.run(p, settle, r, [size[0] / 2, size[1], 1]); });
    const pair = (i: number) => ({ S, rockTex, packed, src: near[i % 2]!, dst: near[(i + 1) % 2]! });
    for (const [seed, limit, from] of [[seedOut!, limitOut!, 0.8], [seedIn!, limitIn!, 0.9]] as const) {
      const e = gpu.device.createCommandEncoder(); const p = e.beginComputePass(); gpu.run(p, seed, pair(1), half); spread.forEach((k, i) => gpu.run(p, k, pair(i), half)); p.end(); gpu.device.queue.submit([e.finish()]);
      await sweep(from, (q) => gpu.run(q, limit, pair(spread.length), [size[0] / 2, size[1], slab]));
    }
    await gpu.device.queue.onSubmittedWorkDone(); for (const b of [packed, raw, below, S, ...near]) b.destroy(); this.tex?.destroy(); this.tex = tex; this.view = rockTex; this.size = size; this.vox = vox; this.version++;
  }
}
