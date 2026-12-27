/*
 * The rock as a volume of distances, computed once on the GPU when the page loads.
 *
 * The formula for the rock (shaders/rock/terrain.wgsl) is far too slow to evaluate along every ray of every picture.
 * It is therefore sampled into a 3D texture. Each voxel holds the distance to the nearest rock surface, negative inside
 * rock, which lets a ray take large steps through empty space without ever passing through a wall.
 *
 * Baking takes three stages:
 *   shape      evaluate the formula, and remove everything that would float in the air
 *   outside    measure the true distance in the open space, and cap the formula with it
 *   inside     the same for the inside of the rock
 */

import type { Gpu } from '../core/gpu';

/** Region covered by the volume, in metres. Keep in step with shaders/rock/rockbox.wgsl. */
const ROCK_ORIGIN = [-0.92, -0.3, 0.0] as const;
const ROCK_SIZE = [3.84, 3.6, 0.96] as const;

/** The volume is baked a few slices at a time. One long job would freeze the display of the whole computer. */
const SLAB = 8;

/** Edge in voxels of the piece that `probe` works out. */
const PROBE_SIZE = 256;

/** Steps of the jump flood that spreads distances: far jumps first, then closer ones to correct them. */
const JUMPS = [16, 8, 4, 2, 1, 1];

/** Share of the progress bar for the first stage. The other two take the rest in equal parts. */
const SHAPE_SHARE = 0.8;

/**
 * Signed distance to the rock in a 3D texture. The renderer and the solver both read this one, so they cannot disagree.
 */
export class RockVolume {
  texture?: GPUTexture;
  view!: GPUTextureView;
  /** Edge of a voxel in metres. */
  voxel = 0;
  /** Goes up with every new bake, so that others notice that the rock has changed. */
  version = 0;

  private readonly kernels: ReturnType<typeof RockVolume.compile>;

  /** Starts compiling right away. `bake` waits for it. */
  constructor(private readonly gpu: Gpu) {
    this.kernels = RockVolume.compile(gpu);
  }

  private static async compile(gpu: Gpu) {
    const shape = ['common', 'terrain', 'slab', 'bake'];
    const clearance = ['slab', 'clearance'];
    // A small one goes first: Gpu.enqueue judges the driver by it.
    const [seed, field, settle, spread, limit] = await Promise.all([
      gpu.compute(clearance, 'seed'),
      gpu.compute(shape, 'rock'),
      gpu.compute(shape, 'settle'),
      gpu.compute(clearance, 'spread'),
      gpu.compute(clearance, 'limit'),
    ]);
    return { field, settle, seed, spread, limit };
  }

  /**
   * Milliseconds the GPU takes for a fixed amount of work: a small piece of rock. It tells which level of detail this
   * computer can handle before anything has been set up for one.
   */
  async probe(): Promise<number> {
    const { gpu } = this;
    const { queue } = gpu.device;
    const { field } = await this.kernels;
    const [width, height] = [PROBE_SIZE, PROBE_SIZE];
    const slab = gpu.uniform('slab', 32);
    const raw = gpu.buffer('raw', width * height * SLAB * 4);
    // Not used by `rock`, but the kernel declares them.
    const [below, packed] = [gpu.buffer('below', 16), gpu.buffer('packed', 16)] as const;
    const bytes = new ArrayBuffer(32);
    // From the middle of the volume, where the surface is and most of the formula is needed.
    new Float32Array(bytes).set([0, 0.3, 0.3, 0.005]);
    new Uint32Array(bytes).set([width, height, SLAB, 0], 4);
    queue.writeBuffer(slab, 0, bytes);

    // The best of a few tries. A chip that was idle needs a moment to get up to speed.
    let best = Infinity;
    for (let i = 0; i < 4; i++) {
      await queue.onSubmittedWorkDone();
      const begun = performance.now();
      const encoder = gpu.device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      gpu.run(pass, field, { slab, raw, below, packed }, [width, height, SLAB]);
      pass.end();
      queue.submit([encoder.finish()]);
      await queue.onSubmittedWorkDone();
      best = Math.min(best, performance.now() - begun);
    }
    [slab, raw, below, packed].forEach((buffer) => buffer.destroy());
    return best;
  }

  /**
   * Bake at the given voxel size. Does nothing if that size is already there.
   * @param progress is called with numbers from 0 to 1
   */
  async bake(voxel: number, progress: (share: number) => void): Promise<void> {
    if (voxel === this.voxel) {
      return;
    }
    const { gpu } = this;
    const { queue } = gpu.device;
    const [width, height, depth] = ROCK_SIZE.map((length) => Math.round(length / voxel)) as [number, number, number];

    const { field, settle, seed, spread, limit } = await this.kernels;

    // Buffers. Distances are measured on a grid of half the resolution, which needs an eighth of the memory.
    const sliceCells = width * height;
    const halfSize = [width / 2, height / 2, depth / 2];
    const slab = gpu.uniform('slab', 32);
    const packed = gpu.buffer('slab', sliceCells * SLAB * 2); // two half floats per word
    const raw = gpu.buffer('raw', sliceCells * SLAB * 4);
    const below = gpu.buffer('below', sliceCells * 4);
    const clearances = [0, 1].map((i) => gpu.buffer(`clearance${i}`, (sliceCells * depth) / 2)) as [
      GPUBuffer,
      GPUBuffer,
    ];
    const texture = gpu.device.createTexture({
      label: 'rock',
      size: [width, height, depth],
      dimension: '3d',
      format: 'r16float',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
    });
    const rockTexture = texture.createView();

    // The uniform, laid out like `Slab`: origin, voxel size, size in voxels, first slice of this slab.
    const slabBytes = new ArrayBuffer(32);
    new Float32Array(slabBytes).set([...ROCK_ORIGIN, voxel]);
    const slabInts = new Uint32Array(slabBytes);
    slabInts.set([width, height, depth], 4);

    /** Run `work` for every slab from the bottom up, and copy each result into the texture. */
    const sweep = async (from: number, work: (pass: GPUComputePassEncoder) => void) => {
      for (let z = 0; z < depth; z += SLAB) {
        slabInts[7] = z;
        queue.writeBuffer(slab, 0, slabBytes);

        const encoder = gpu.device.createCommandEncoder();
        const pass = encoder.beginComputePass();
        work(pass);
        pass.end();
        encoder.copyBufferToTexture(
          { buffer: packed, bytesPerRow: width * 2, rowsPerImage: height },
          { texture, origin: [0, 0, z] },
          [width, height, SLAB],
        );
        queue.submit([encoder.finish()]);

        // Wait now and then, so that the progress shown is real and the queue does not grow without limit.
        if (z % 32 === 0) {
          await queue.onSubmittedWorkDone();
          progress(from + (z / depth) * (from ? (1 - SHAPE_SHARE) / 2 : SHAPE_SHARE));
        }
      }
    };

    // Stage 1: the shape. `settle` must see the slabs from the bottom up, because it carries support upwards.
    await sweep(0, (pass) => {
      const bindings = { slab, raw, below, packed };
      gpu.run(pass, field, bindings, [width, height, SLAB]);
      gpu.run(pass, settle, bindings, [width / 2, height, 1]);
    });

    // Stages 2 and 3: true distances. Each jump reads one buffer and writes the other.
    const flood = (i: number, task: GPUBuffer) => ({
      slab,
      rockTexture,
      packed,
      src: clearances[i % 2]!,
      dst: clearances[(i + 1) % 2]!,
      task,
    });
    // Laid out like `Task` in clearance.wgsl: side, stride.
    const tasks: GPUBuffer[] = [];
    const makeTask = (side: number, stride: number) => {
      const task = gpu.uniform('task', 16);
      const bytes = new ArrayBuffer(16);
      new Float32Array(bytes)[0] = side;
      new Int32Array(bytes)[1] = stride;
      queue.writeBuffer(task, 0, bytes);
      tasks.push(task);
      return task;
    };
    const sides = [
      [1, SHAPE_SHARE], // the open space
      [-1, (1 + SHAPE_SHARE) / 2], // the inside of the rock
    ] as const;
    for (const [side, from] of sides) {
      const jumps = JUMPS.map((stride) => makeTask(side, stride));
      const anyTask = jumps[0]!; // `seed` and `limit` only read the side
      const encoder = gpu.device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      gpu.run(pass, seed, flood(1, anyTask), halfSize);
      jumps.forEach((jump, i) => gpu.run(pass, spread, flood(i, jump), halfSize));
      pass.end();
      queue.submit([encoder.finish()]);
      await sweep(from, (slabPass) =>
        gpu.run(slabPass, limit, flood(JUMPS.length, anyTask), [width / 2, height, SLAB]),
      );
    }

    // Free the scratch memory and replace the old volume.
    await queue.onSubmittedWorkDone();
    for (const buffer of [packed, raw, below, slab, ...clearances, ...tasks]) {
      buffer.destroy();
    }
    this.texture?.destroy();
    this.texture = texture;
    this.view = rockTexture;
    this.voxel = voxel;
    this.version++;
  }
}
