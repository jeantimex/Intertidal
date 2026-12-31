/*
 * The simulation: every GPU buffer it needs, and the order in which the compute shaders run on them.
 *
 * One call of `step()` advances the water by one time step `dt`:
 *
 *   1. sort        every few steps, particles that are close in space are moved close together in memory
 *   2. to grid     particles add their mass and momentum to the cells around them
 *   3. forces      gravity, incoming waves and the pointer change the grid velocity
 *   4. pressure    a linear system is built and solved, so that water neither piles up nor thins out
 *   5. to particles   the corrected grid velocity is handed back, and the particles move
 *   6. top up      new particles replace water that left through the open sides
 *   7. whitewater  spray, foam and bubbles are born, pushed around and removed
 *
 * With the SPH solver, steps 1 to 5 are replaced: the particles push each other apart directly, in several substeps, and
 * are then added to the grid so that everything after them finds what it needs.
 *
 * `surface()` runs once per picture instead of once per step. It turns the particles into the smooth surface and the
 * lists of droplets, foam specks and bubbles that the renderer draws.
 *
 * The guides in docs/ explain the method; the shaders in `shaders/solver`, `shaders/sph`, `shaders/whitewater` and `shaders/surface` hold it.
 */

import { Gpu, linear, type Kernel, type Resources } from '../core/gpu';
import { smoothstep } from '../core/math';
import { motionBlock, settings } from '../settings';
import type { Scene } from '../scene';
import { START_TIME, writeWaves } from './waves';

type Vec3 = [number, number, number];

/** All compute shaders of the simulation, by name. */
export type Kernels = Record<string, Kernel>;

/** Size of the simulated box in metres: across, along the inlet, up. Same value as in shared/common.wgsl. */
export const DOMAIN = [2.076, 1.74, 0.876] as const;

/** What a level of detail costs and gives. */
export interface Quality {
  /** Edge of a grid cell in metres. */
  dx: number;
  /**
   * Time step in seconds. Chosen so that a 60 Hz display at normal playback speed gets a whole number of steps. On Lite, it
   * gets one in every second frame.
   */
  dt: number;
  /** Room for this many liquid particles. */
  particles: number;
  /** Room for this many spray, foam and bubble particles. */
  whitewater: number;
  /** Sweeps of the pressure solver per step. One sweep updates all red cells, then all black ones. */
  sweeps: number;
  /** Edge of a voxel of the rock volume in metres. */
  rockVoxel: number;
}

export const QUALITY = {
  lite: { dx: 0.02, dt: 1 / 60, particles: 0.45e6, whitewater: 0.4e6, sweeps: 18, rockVoxel: 0.01 },
  low: { dx: 0.016, dt: 1 / 120, particles: 0.8e6, whitewater: 0.7e6, sweeps: 22, rockVoxel: 0.0075 },
  medium: { dx: 0.012, dt: 1 / 120, particles: 1.9e6, whitewater: 1.4e6, sweeps: 28, rockVoxel: 0.005 },
  high: { dx: 0.0095, dt: 1 / 240, particles: 3.7e6, whitewater: 2.0e6, sweeps: 36, rockVoxel: 0.005 },
  ultra: { dx: 0.008, dt: 1 / 240, particles: 6.0e6, whitewater: 2.6e6, sweeps: 44, rockVoxel: 0.005 },
} satisfies Record<string, Quality>;
export type QualityName = keyof typeof QUALITY;

/**
 * Ways to move the liquid: pressure on a grid (PIC/APIC), the same with fewer, heavier particles in deep water (adaptive),
 * or directly between particles (SPH).
 */
export const SOLVERS = ['apic', 'adaptive', 'sph'] as const;
export type Solver = (typeof SOLVERS)[number];

/**
 * Slightly larger waves compensate for numerical damping on the grid. The value
 * for SPH was found by trying: with it, a surge moves as much water and leaves as much foam as with the grid solver.
 */
const WAVE_GAIN = { apic: 1.25, adaptive: 1.45, sph: 1.6 } satisfies Record<Solver, number>;

/**
 * How strongly churning water traps air (emit.wgsl). The larger particles of the adaptive solver and the smoothing of
 * SPH both blur velocity gradients. With these factors all solvers leave about as much foam from the same waves.
 */
const CHURN_GAIN = { apic: 1, adaptive: 1.2, sph: 1.4 } satisfies Record<Solver, number>;

/** Old foam on water with low waves (emit.wgsl). SPH keeps more particles close to the surface, so each brings less. */
const NET_RATE = { apic: 28, adaptive: 28, sph: 8 } satisfies Record<Solver, number>;

/**
 * Foam lives shorter with SPH. Its water comes to rest between waves, so nothing tears foam apart, and at full life it
 * piles up into white sheets. The panel's setting is multiplied by this.
 */
const FOAM_LIFE = { apic: 1, adaptive: 1, sph: 0.5 } satisfies Record<Solver, number>;

/** Steps between two sorts. Particles drift apart slowly, so sorting every step would cost more than it saves. */
const SORT_EVERY = 12;

/** Adaptive solver: particle slots it needs, relative to the other solvers. */
const ADAPTIVE_SLOTS = 0.6;

/** Factor of over-relaxation in the pressure solver: 1 is plain Gauss-Seidel, 2 is the limit of stability. */
const OVER_RELAXATION = 1.8;

/** SPH: how far sound may travel in one substep, as a share of a grid cell. More than this and the water explodes. */
const SOUND_PER_SUBSTEP = 0.6;
/** SPH: time step in seconds on High and Ultra. */
const SPH_SHORTEST_STEP = 1 / 120;

/**
 * Wave sizes between which the drawn surface changes over from the map of a calm sea (calmsea.wgsl) to the particles.
 * Below the first, waves are lower than the noise of the particles.
 */
const CALM_SIZES = [0.2, 0.6] as const;
/** Seconds in which that change happens after the wave size was changed: a splash must not freeze in the air. */
const CALM_TIME = 1.2;
/** Seconds in which the waves follow the slider. At once would jolt the water at the open edges. */
const WAVE_TIME = 0.5;
/** Way of the fastest wave on that map per substep, in cells. Above 0.7 it would become unstable. */
const CALM_COURANT = 0.6;
/** Speed of that wave in m/s: sqrt(9.81 * REACH) in calmsea.wgsl. */
const CALM_WAVE_SPEED = 1.085;

/** Width in metres of the strip along the open sides that is cut off a block. Same as in diorama/plot.wgsl. */
const blockCut = (terrain: Scene['terrain']) => (terrain === 'headland' ? 0.06 : 0);

/** Shader files for the open sea. The miniature also has waves that run back out. */
export const seaFiles = (terrain: Scene['terrain']) => ['waves', terrain === 'headland' ? 'outgoing' : 'noutgoing'];

/** Steps for which outgoing waves are remembered. Same value as in outgoing.wgsl. */
const OUTGOING_ROWS = 256;

/** Edge in metres of a cell of the flat map on which foam is counted. */
const FOAM_MAP_CELL = 0.006;

/** Radius in metres of the patch of water that the pointer stirs. */
const STIR_RADIUS = 0.07;

/** Kernels that walk over particles are dispatched in rows of this many, so capacities are rounded up to it. */
const PARTICLE_ROW = 65536;

// Bytes per element. These must match the structs in the shaders.
const PARAMS_BYTES = 720;
const PARTICLE_BYTES = 16; // position, id
const MOTION_BYTES = 48; // velocity, velocity gradient
const MATRIX_ROW_BYTES = 8 + 36; // a plain row and a full one, see matrixlists.wgsl
const WHITEWATER_BYTES = 32; // position, life, velocity, kind and id
const MIST_BYTES = 32; // position, life, velocity, id

/** Slots for droplets of fine spray, the same at every level of detail. */
export const MAX_MIST = 2 * PARTICLE_ROW;
const DROP_BYTES = 32; // position, radius, velocity, id

// Longest list of droplets the renderer is given.
const MAX_DROPS = 400_000;

// Where things sit in the parameter block, counted in 32-bit words. The order is that of `Params` in common.wgsl.
const PARAM_STEP_INDEX = 11;
const PARAM_FOAM_MAP_CELL = 14;
const PARAM_TIME = 19;
const PARAM_POINTER = 24;
const PARAM_SETTINGS = 160;
const PARAM_FOAM_LIFE = 164;
const PARAM_SUBSTEP = 175;
const PARAM_USUAL_PARTICLES = 176;
const PARAM_DISPLAY_OFFSET = 177;
const PARAM_CALM_SHARE = 178;
const PARAM_SEA_STEP = 179;

/** Specks drawn for each foam particle. Keep in step with foam_copies() in domesize.wgsl, which explains it. */
export const foamCopies = (maxWhitewater: number) => Math.max(Math.floor(0.8e6 / maxWhitewater + 0.5), 1);

/** Compiles kernels from shader files, joined with those that all of them need. */
const compilerFor =
  (gpu: Gpu) =>
  (shaders: string[], entry?: string, constants?: Record<string, number>): Promise<Kernel> =>
    gpu.compute(['common', 'records', 'grid', ...shaders], entry, constants);

/** Wait for a set of kernels. */
const collect = async (pending: Record<string, Promise<Kernel>>): Promise<Kernels> =>
  Object.fromEntries(
    await Promise.all(Object.entries(pending).map(async ([name, kernel]) => [name, await kernel] as const)),
  );

/** Move towards a target, most of the way within `time` seconds, and arrive in the end. */
const approach = (value: number, target: number, dt: number, time: number) => {
  const next = target + (value - target) * Math.exp(-dt / time);
  return Math.abs(next - target) < 1e-3 ? target : next;
};

/** How much of the surface the calm sea takes over at this wave size, 0 to 1. */
const calmShareAt = (size: number) => 1 - smoothstep(CALM_SIZES[0], CALM_SIZES[1], size);

/** Number of cells in a grid. */
const cellCount = (size: readonly number[]) => size.reduce((product, n) => product * n, 1);

/** While the solver compiles, extend the open sea across the inlet. A zero grid size tells water.wgsl
 * there is no simulated region yet. The renderer still needs valid bindings for the three volumes. */
export class OpenSea {
  readonly resources: Resources;
  readonly empty: GPUTextureView;
  readonly maxWhitewater: number;
  time = START_TIME;
  private readonly data = new Float32Array(PARAMS_BYTES / 4);
  private readonly params: GPUBuffer;
  private readonly outgoing: GPUBuffer;
  private readonly texture: GPUTexture;

  constructor(
    private readonly gpu: Gpu,
    quality: Quality,
    private readonly solver: Solver,
  ) {
    this.params = gpu.uniform('preview', PARAMS_BYTES);
    this.outgoing = gpu.buffer('outgoing', 16);
    this.resources = { params: this.params, outgoing: this.outgoing };
    this.maxWhitewater = quality.whitewater;
    this.texture = gpu.device.createTexture({
      size: [1, 1, 1],
      dimension: '3d',
      format: 'r8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    });
    this.empty = this.texture.createView();
    const { dx, dt } = quality;
    this.data.set([FOAM_MAP_CELL, dx, dt, 1 / dx, dx / 2], PARAM_FOAM_MAP_CELL);
    this.data.set(motionBlock(settings), PARAM_SETTINGS);
  }

  advance(seconds: number) {
    this.time += seconds;
    this.data[PARAM_TIME] = this.time;
    writeWaves(this.data, this.time, settings.motion.waves, WAVE_GAIN[this.solver], settings.emission.amount);
    this.gpu.device.queue.writeBuffer(this.params, 0, this.data);
  }

  destroy() {
    this.params.destroy();
    this.outgoing.destroy();
    this.texture.destroy();
  }
}

/** Liquid by APIC or SPH with cut-cell rock and a free-surface pressure solve, plus foam, spray and bubbles. */
export class Sim {
  /** Cells of the solver grid. */
  readonly gridSize: Vec3;
  /** Voxels of the drawn water surface, twice as fine as the solver grid. The first number is padded, see below. */
  readonly surfaceSize: Vec3;
  /** Cells of the coarse volume that holds bubble density and wetness, half as fine as the solver grid. */
  readonly volumeSize: Vec3;
  /** Cells of the flat map on which foam is counted. */
  readonly foamMapSize: [number, number];
  /** Edge of a surface voxel in metres. */
  readonly voxel: number;
  readonly maxParticles: number;
  readonly maxWhitewater: number;

  /** All buffers by the name they have in the shaders. `Gpu` binds them by that name. */
  readonly resources: Resources = {};
  /** Density of water for drawing: the surface is where it crosses a fixed value. */
  readonly surfaceTexture: GPUTexture;
  /** Highest and lowest density per block of 8³ voxels, so that rays can skip empty space. */
  readonly occupancyTexture: GPUTexture;
  /** Bubbles per volume, and how wet each place is. */
  readonly volumeTexture: GPUTexture;

  /** Simulated time in seconds. It starts below zero, before the first surge arrives. */
  time = START_TIME;
  /** Steps since the last restart. */
  steps = 0;
  /** What the pointer does to the water: where it is, how fast it moves, and how strongly it pulls the water along. */
  stir = { position: [0, 0, 0], velocity: [0, 0, 0], strength: 0 };

  /** Size of the waves now. It follows the slider. */
  private waveSize = settings.motion.waves;
  private lastGrowth?: Pick<typeof settings.foam, 'birthRate' | 'mergeRate' | 'largeGrowth' | 'seedDensity'>;
  /** How much of the drawn surface comes from the map of a calm sea. */
  private calmShare = calmShareAt(this.waveSize);
  /** The map holds the waves of the last step. While the calm sea is not needed it is left alone. */
  private calmSeaRuns = false;

  /** Bins of the particle sort: one per block of 4³ cells, and a last one for unused particles. */
  private readonly binCount: number;
  /** Uniforms for the red and the black half of a pressure sweep, by relaxation factor. */
  private readonly halfSweeps = new Map<number, GPUBuffer[]>();

  /** The parameter block as it is sent to the GPU, seen as floats and as whole numbers. */
  private readonly paramBytes = new ArrayBuffer(PARAMS_BYTES);
  private readonly paramFloats = new Float32Array(this.paramBytes);
  private readonly paramInts = new Uint32Array(this.paramBytes);

  /** Everything that must be freed with this simulation. */
  private readonly owned: (GPUBuffer | GPUTexture)[] = [];
  private readonly textureViews = new WeakMap<GPUTexture, GPUTextureView>();

  private constructor(
    private readonly gpu: Gpu,
    private readonly kernels: Kernels,
    readonly quality: Quality,
    readonly solver: Solver,
  ) {
    const { dx, dt } = quality;

    // Grid sizes. The small constant keeps rounding noise from adding a cell where the box is an exact multiple of dx.
    this.gridSize = DOMAIN.map((length) => Math.ceil(length / dx - 1e-3)) as Vec3;
    this.voxel = dx / 2;
    this.surfaceSize = this.gridSize.map((n) => n * 2) as Vec3;
    // Copying a buffer into a texture needs rows of a multiple of 256 bytes, which is 128 half floats.
    this.surfaceSize[0] = Math.ceil(this.surfaceSize[0] / 128) * 128;
    this.volumeSize = this.gridSize.map((n) => Math.ceil(n / 2)) as Vec3;
    this.foamMapSize = [Math.ceil(DOMAIN[0] / FOAM_MAP_CELL), Math.ceil(DOMAIN[1] / FOAM_MAP_CELL)];
    const usualParticles = Math.ceil(quality.particles / PARTICLE_ROW) * PARTICLE_ROW;
    const share = solver === 'adaptive' ? ADAPTIVE_SLOTS : 1;
    this.maxParticles = Math.ceil((usualParticles * share) / PARTICLE_ROW) * PARTICLE_ROW;
    this.maxWhitewater = Math.ceil(quality.whitewater / PARTICLE_ROW) * PARTICLE_ROW;

    // The part of the parameter block that never changes. The zero is the step index, which `upload` fills in.
    this.paramInts.set([
      ...this.gridSize,
      this.maxParticles,
      ...this.surfaceSize,
      this.maxWhitewater,
      ...this.volumeSize,
      0,
      ...this.foamMapSize,
    ]);
    this.paramFloats.set([FOAM_MAP_CELL, dx, dt, 1 / dx, this.voxel, 0], PARAM_FOAM_MAP_CELL);
    this.paramFloats[PARAM_USUAL_PARTICLES] = usualParticles;

    this.createParticleBuffers();
    this.binCount = cellCount(this.gridSize.map((n) => Math.ceil(n / 4))) + 1;
    this.createSortBuffers();
    this.createGridBuffers();
    if (solver === 'sph') {
      this.createSphBuffers();
    }
    this.createWhitewaterBuffers();
    this.createSurfaceBuffers();

    this.surfaceTexture = this.createVolume(
      'surface',
      this.surfaceSize,
      'r16float',
      gpu.directSurface ? GPUTextureUsage.STORAGE_BINDING : GPUTextureUsage.COPY_DST,
    );
    if (gpu.directSurface) {
      this.resources.surfaceOutput = this.view(this.surfaceTexture);
    }
    this.occupancyTexture = this.createVolume(
      'occupancy',
      this.surfaceSize.map((n) => Math.ceil(n / 8)) as Vec3,
      'rgba16float',
      GPUTextureUsage.STORAGE_BINDING,
    );
    this.volumeTexture = this.createVolume('volume', this.volumeSize, 'rgba16float', GPUTextureUsage.STORAGE_BINDING);
  }

  /** Create a storage buffer and register it under the name the shaders use. */
  private createBuffer(name: string, bytes: number, usage = 0): void {
    const buffer = this.gpu.buffer(name, bytes, usage);
    this.owned.push(buffer);
    this.resources[name] = buffer;
  }

  private createParticleBuffers(): void {
    const params = this.gpu.uniform('params', PARAMS_BYTES);
    this.owned.push(params);
    this.resources.params = params;
    const controls = this.gpu.uniform('controls', 16);
    this.resources.controls = controls;
    this.owned.push(controls);

    this.createBuffer('particles', this.maxParticles * PARTICLE_BYTES);
    // Velocity is kept apart from position: many kernels only need the position, and then read a quarter of the memory.
    this.createBuffer('motions', this.maxParticles * MOTION_BYTES);
    // A stack of unused particle slots: first how many there are, then their numbers.
    this.createBuffer('freeSlots', (this.maxParticles + 4) * 4);
  }

  private createSortBuffers(): void {
    // Sorting copies from one pair of buffers to the other, and then they swap roles.
    this.createBuffer('sortedParticles', this.maxParticles * PARTICLE_BYTES);
    if (this.solver === 'sph') {
      return; // it has a sort of its own, see createSphBuffers
    }
    this.createBuffer('sortedMotions', this.maxParticles * MOTION_BYTES);

    // Bins are summed up in groups of 256. Both buffers are rounded up to whole workgroups.
    const groups = Math.ceil(this.binCount / 256);
    this.createBuffer('binCounts', Math.ceil(groups / 4) * 4096);
    this.createBuffer('binSums', Math.ceil(groups / 4) * 16);
  }

  private createGridBuffers(): void {
    const cells = cellCount(this.gridSize);

    this.createBuffer('gridSums', cells * 24); // mass and momentum on the three lower faces, as whole numbers
    this.createBuffer('cellCounts', cells * 4); // liquid particles per cell
    this.createBuffer('fillLevels', cells * 4); // smoothed share of the cell that is water
    this.createBuffer('solidDistance', cells * 4); // distance to rock at the lower corner, negative inside
    this.createBuffer('openFractions', cells * 16); // share of each lower face, and of the cell, that is not rock
    this.createBuffer('gridVelocity', cells * 16); // velocity on the lower faces, and which of them can be trusted
    this.createBuffer('activeCells', cells * 4); // 1 where pressure is solved
    this.createBuffer('pressure', cells * 4); // kept between steps: the last solution is a good first guess

    // Lists for red and for black cells, see matrixlists.wgsl. Each has room for a quarter of all cells.
    this.createBuffer('matrix', 16 + Math.ceil(cells / 4) * 2 * MATRIX_ROW_BYTES); // begins with four lengths
    this.createBuffer('sweepArgs', 32, GPUBufferUsage.INDIRECT);
    this.createBuffer('waterLevel', 16);
    this.createBuffer('outgoing', 4 * OUTGOING_ROWS * this.gridSize[0]);
    if (this.solver === 'adaptive') {
      const blocks = cellCount(this.volumeSize);
      this.createBuffer('coarseMatrix', 16 + (blocks + 1) * MATRIX_ROW_BYTES);
      this.createBuffer('coarsePressure', blocks * 4);
    }
    // Only the adaptive solver writes to it, but the kernel of the sweeps declares it.
    this.createBuffer('cellErrors', this.solver === 'adaptive' ? cells * 8 : 16);

    // Only tiles near water are worked on. `tilesBefore` finds those that have just run dry and must be reset.
    const tiles = cellCount(this.tileGridSize);
    this.createBuffer('tilesNow', tiles * 4);
    this.createBuffer('tilesBefore', tiles * 4);
    this.createBuffer('tileList', tiles * 4);
    this.createBuffer('tileArgs', 16, GPUBufferUsage.INDIRECT);
  }

  /** Tiles of 4 x 4 x 8 cells along each axis. */
  private get tileGridSize(): Vec3 {
    const [x, y, z] = this.gridSize;
    return [Math.ceil(x / 4), Math.ceil(y / 4), Math.ceil(z / 8)];
  }

  private createSphBuffers(): void {
    // One bin per cell, plus one for unused slots, summed up in groups of 256 bins and blocks of 256 groups.
    const groups = Math.ceil((cellCount(this.gridSize) + 1) / 256);
    this.createBuffer('sphBins', groups * 1024);
    this.createBuffer('sphGroups', groups * 4);
    this.createBuffer('sphBlocks', Math.ceil(groups / 256) * 4);

    this.createBuffer('sphVelocities', this.maxParticles * 16);
    this.createBuffer('sphSortedVelocities', this.maxParticles * 16);
    this.createBuffer('sphDensities', this.maxParticles * 16); // density, near density, distance to the wall
    this.createBuffer('sphNeighbours', this.maxParticles * 36); // which particles around are within reach, as bits
  }

  private createWhitewaterBuffers(): void {
    const mapCells = cellCount(this.foamMapSize);
    const volumeCells = cellCount(this.volumeSize);

    this.createBuffer('whitewater', this.maxWhitewater * WHITEWATER_BYTES);
    this.createBuffer('whitewaterHead', 16); // next slot to hand out; the oldest particle is replaced
    this.createBuffer('mist', MAX_MIST * MIST_BYTES); // fine spray
    this.createBuffer('mistHead', 16); // next slot to hand out, and the number of droplets in the air
    this.createBuffer('whitewaterCounts', (mapCells + volumeCells) * 4); // foam per area, then bubbles per volume
    this.createBuffer('foamLayers', mapCells * 4); // foam per area, 1 is one closed layer
    this.createBuffer('foamLayersBlurred', mapCells * 4);
    this.createBuffer('foamPotential', mapCells * 8); // potential and neighbourhood thickness
    this.createBuffer('pitSpots', mapCells * 9 * 4);
    this.createBuffer('pits', this.maxWhitewater * 16);
    this.createBuffer('partners', this.maxWhitewater * 4);
    this.createBuffer('wetness', volumeCells * 4);
    // Floating sand. Scenes without a beach only need something to bind.
    for (const name of ['silt', 'siltNext']) {
      this.createBuffer(name, this.hasSand ? cellCount(this.volumeSize) * 4 : 16);
    }
  }

  private createSurfaceBuffers(): void {
    const voxels = cellCount(this.surfaceSize);
    const blocks = cellCount(this.surfaceSize.map((n) => Math.ceil(n / 8)));

    this.createBuffer('densitySums', voxels * 4);
    this.createBuffer('surfaceDensity', voxels * 4);
    this.createBuffer('surfaceScratch', voxels * 4);
    // Height and motion of a calm sea. Two maps take turns.
    this.createBuffer('calmSea', this.gridSize[0] * this.gridSize[1] * 16);
    this.createBuffer('calmSeaNext', this.gridSize[0] * this.gridSize[1] * 16);
    if (!this.gpu.directSurface) {
      this.createBuffer('packedSurface', voxels * 2); // two half floats per word for the texture copy
    }

    // Only blocks near water are worked on. `blocksBefore` finds those that have just run dry and must be cleared.
    this.createBuffer('blocksNow', blocks * 4);
    this.createBuffer('blocksBefore', blocks * 4);
    this.createBuffer('blockList', blocks * 4);
    this.createBuffer('blockArgs', 16, GPUBufferUsage.INDIRECT);

    // What the renderer draws, and how much of it.
    this.createBuffer('dropList', MAX_DROPS * DROP_BYTES);
    this.createBuffer('foamList', this.maxWhitewater * 4);
    this.createBuffer('domeList', this.maxWhitewater * 4);
    this.createBuffer('drawArgs', 64, GPUBufferUsage.INDIRECT);
  }

  private createVolume(label: string, size: Vec3, format: GPUTextureFormat, usage: number): GPUTexture {
    const texture = this.gpu.device.createTexture({
      label,
      size,
      dimension: '3d',
      format,
      usage: usage | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.owned.push(texture);
    return texture;
  }

  /**
   * The pressure solver alternates between red and black cells. Each colour has its own uniform, written only once. It holds
   * the relaxation factor and the colour.
   */
  private createHalfSweeps(relaxation: number): GPUBuffer[] {
    return [0, 1].map((color) => {
      const buffer = this.gpu.uniform('sweep', 16);
      const data = new DataView(new ArrayBuffer(16));
      data.setFloat32(0, relaxation, true);
      data.setUint32(4, color, true);
      this.gpu.device.queue.writeBuffer(buffer, 0, data.buffer);
      this.owned.push(buffer);
      return buffer;
    });
  }

  /** Create the buffers, read the rock into the grid and fill the inlet with calm water. */
  static create(
    gpu: Gpu,
    kernels: Kernels,
    quality: Quality,
    rockTexture: GPUTextureView,
    linearSampler: GPUSampler,
    solver: Solver = 'apic',
  ): Sim {
    // The largest buffer decides whether this level of detail fits on the graphics card.
    const largest = Math.ceil(quality.particles / PARTICLE_ROW) * PARTICLE_ROW * MOTION_BYTES;
    if (largest > gpu.device.limits.maxStorageBufferBindingSize) {
      throw new Error(
        'This graphics card does not allow buffers large enough for this quality level. Choose a lower one.',
      );
    }

    // SPH divides every step into substeps, as many as the speed of sound asks for. Longer steps do not make it less
    // stable, and there is less work around the substeps.
    const dt = solver === 'sph' ? Math.max(quality.dt, SPH_SHORTEST_STEP) : quality.dt;
    const sim = new Sim(gpu, kernels, { ...quality, dt }, solver);
    sim.upload();
    sim.readRock(rockTexture, linearSampler);
    sim.reset();
    return sim;
  }

  /**
   * Compile the kernels that every solver needs. A kernel is a list of shader files joined together, and the name of the
   * function to start. They do not depend on the level of detail, so once is enough.
   */
  static async compile(gpu: Gpu, terrain: Scene['terrain']): Promise<Kernels> {
    const compile = compilerFor(gpu);
    const box = terrain === 'headland' ? 'blockbox' : 'rockbox';
    const shore = { terrain: '', cove: '', bay: 'bayshore', headland: 'sandbar' }[terrain];

    return collect({
      // Rock, once at the start
      sampleRock: compile([box, 'solidgrid'], 'sample_field'),
      smoothRock: compile(['solidblur'], 'blur'),
      openFaces: compile(['solidface'], 'faces'),

      // Emptying the inlet
      clearParticles: compile([...seaFiles(terrain), 'seed'], 'reset'),

      // The liquid on the grid
      wipeTiles: compile(['tile', 'wipe']),
      listTiles: compile(['tiles']),
      fillLevels: compile(['tile', 'fill']),
      waterLevel: compile(['waves', 'level']),
      calmSea: compile(['waves', 'calmsea']),
      ...(terrain === 'headland' && { backwash: compile(['waves', 'backwash']) }),

      // Wetness, and later bubbles
      volume: compile(['volume']),
      // Sand stirred up by the waves
      ...(shore && { silt: compile(['solid', 'gather', shore, 'silt']) }),
    });
  }

  /** These passes are only needed after the last warmup step. */
  static compileSurface(gpu: Gpu, terrain: Scene['terrain']): Promise<Kernels> {
    const compile = compilerFor(gpu);
    const smoothing = ['block', gpu.directSurface ? 'surfstore' : 'surfpack', 'surfblur'];
    return collect({
      listBlocks: compile(['blocks']),
      resolve: compile([...seaFiles(terrain), 'block', 'calmheight', 'resolve'], 'main', { CUT: blockCut(terrain) }),
      smoothSurface: compile(smoothing, 'blur'),
      storeSurface: compile(smoothing, 'blur_and_store'),
      occupancy: compile(['occupancy']),
    });
  }

  /** Compile foam, spray and bubbles before the first liquid step. */
  static async compileWhitewater(gpu: Gpu, solver: Solver, terrain: Scene['terrain']): Promise<Kernels> {
    const compile = compilerFor(gpu);
    const cove = terrain === 'cove';
    const cut = { CUT: blockCut(terrain) };
    const move = ['solid', 'gather', 'diffuse'];
    // Shorten airborne arcs during half-speed playback without speeding up the sea.
    const flight = { FLIGHT_RATE: cove ? 1.55 : 1 };
    const foam = { COVE_FOAM: Number(cove) };
    // Seen from as far as the miniature, foam is a net of fine threads.
    const threads = terrain === 'headland' && { FILAMENTS: 1 };
    return collect({
      emit: compile(['waves', 'droplet', 'threads', 'seathreads', 'emit'], 'main', {
        ...foam,
        ...threads,
        CHURN_GAIN: CHURN_GAIN[solver],
        NET_RATE: NET_RATE[solver],
        NET_LIFE: solver === 'sph' ? 2 : 1,
        CREST_GAIN: { adaptive: 1, apic: 1.42, sph: 2.0 }[solver],
        COVE_APIC: Number(cove && solver === 'apic'),
        CREST_THRESHOLD: solver === 'sph' ? 0.45 : 0,
      }),
      moveMist: compile(['waves', 'solid', 'gather', 'droplet', 'drift'], 'main', { ...flight, ...cut }),
      countWhitewater: compile(['scatter']),
      claimSpots: compile(['pitsize', 'claim']),
      packBubbles: compile(['pitsize', 'foamcontrols', 'packing']),
      mergeBubbles: compile(['pitsize', 'foamcontrols', 'packing'], 'merge'),
      foamLayers: compile(['raft']),
      foamBlur: compile(['threads', 'cohere'], 'across', { ...foam, ...threads, ...(threads && { MOST_LAYERS: 6 }) }),
      foamPotential: compile(['threads', 'cohere'], 'main', { ...foam, ...threads }),
      moveWhitewater:
        solver === 'sph'
          ? compile(move, 'main', {
              ...foam,
              ...flight,
              // Let incoming foam reach the rock and gather on the quieter SPH surface.
              THIN_AGEING: cove ? 1.16 : 1.9,
              RAFT_AGEING: cove ? 0.68 : 1.9,
              WALL_ROOM: 1.5,
            })
          : compile(move, 'main', {
              ...foam,
              ...flight,
              WALL_ROOM: cove ? 0 : 1.5,
              // Loose specks go soon, so the water between threads is clear.
              ...(threads && { ...threads, THIN_AGEING: 2.6, RAFT_AGEING: 0.6, PILE_AGEING: 0.3 }),
            }),
      listDrops: compile(['waves', 'compact'], 'liquid'),
      listWhitewater: compile(['waves', 'compact'], 'white', { ...flight, ...cut }),
    });
  }

  /**
   * Compile the kernels that only one solver needs. Done when it is first chosen: on a first visit every shader can cost
   * half a second, so nobody should wait for those of the other solver.
   */
  static async compileSolver(gpu: Gpu, solver: Solver, terrain: Scene['terrain']): Promise<Kernels> {
    const compile = compilerFor(gpu);
    const cove = terrain === 'cove';
    const sea = seaFiles(terrain);

    if (solver !== 'sph') {
      // Overrides must exist in the shader, so they are only named where they do.
      const ADAPTIVE = solver === 'adaptive' ? 1 : 0;
      const onlyAdaptive: Record<string, Promise<Kernel>> = ADAPTIVE
        ? {
            mergeTally: compile(['waves', 'deep', 'merge'], 'tally'),
            merge: compile(['waves', 'deep', 'merge'], 'merge'),
            split: compile(['waves', 'deep', 'split']),
            pressureErrors: compile(['matrixlists', 'sor'], 'residual'),
            coarsen: compile(['tile', 'matrixlists', 'coarsen'], 'main', { COARSE: 1 }),
            coarseSweep: compile(['matrixlists', 'sor'], 'main', { COARSE: 1 }),
            refine: compile(['tile', 'matrixlists', 'refine'], 'main', { COARSE: 1 }),
          }
        : {};
      return collect({
        ...onlyAdaptive,

        // Filling the inlet, and topping it up
        fillBasin: compile([...sea, 'seed'], 'main', { INIT: 1, ADAPTIVE }),
        topUp: compile([...sea, 'seed'], 'main', { ADAPTIVE }),

        // Sorting particles
        sortTally: compile(['sort'], 'tally'),
        sortGroupSums: compile(['sort'], 'block_sum'),
        sortScan: compile(['sort'], 'scan'),
        sortSpread: compile(['sort'], 'spread'),
        sortFreeCount: compile(['sort'], 'free_count'),
        sortPlace: compile(['sort'], 'place'),

        // Liquid
        particlesToGrid: compile(['p2g'], 'main', { ADAPTIVE }),
        gridForces: compile(['tile', ...sea, 'gridupdate']),
        // Limit drift correction to 65% at 240 Hz in Cove without slowing the simulation.
        pressureRows: compile(['tile', 'freesurface', 'matrixlists', 'matrix'], 'main', {
          MIN_DRIFT_DT: cove && !ADAPTIVE ? 1 / 156 : 0,
        }),
        sweepArgs: compile(['matrixlists', 'args']),
        pressureSweep: compile(['matrixlists', 'sor']),
        applyPressure: compile(['tile', 'freesurface', 'project']),
        gridToParticles: compile([...sea, 'solid', 'gather', 'g2p'], 'main', {
          SOAK: terrain === 'bay' || terrain === 'headland' ? 3.5 : 0,
        }),

        splat: compile(['splat']),
      });
    }

    return collect({
      sphFillBasin: compile([...sea, 'seed'], 'main', { INIT: 1, JITTER: 0.2 }),
      sphTopUp: compile([...sea, 'seed'], 'main', { JITTER: 0.2 }),
      sphLoad: compile(['waves', 'sphkernel', 'sphforces'], 'load'),
      sphForces: compile(['waves', 'sphkernel', 'sphforces']),
      sphGroupSums: compile(['sphkernel', 'sphsort'], 'group_sums'),
      sphBlockSums: compile(['sphkernel', 'sphsort'], 'block_sums'),
      sphScan: compile(['sphkernel', 'sphsort'], 'scan'),
      sphSpread: compile(['sphkernel', 'sphsort'], 'spread'),
      sphPlace: compile(['sphkernel', 'sphsort'], 'place'),
      sphDensity: compile(['solid', 'sphwalls', 'sphkernel', 'sphdensity']),
      sphPressure: compile(['solid', 'sphwalls', 'sphkernel', 'sphpressure']),
      sphStore: compile(['sphstore']),
      particlesToGrid: compile(['p2g'], 'main', { SIZE_X: 5, SIZE_Y: 3, SIZE_Z: 45, COLUMNS: 1 }),
      sphGrid: compile(['tile', 'sphgrid']),
      sphSharpen: compile(['waves', 'solid', 'gather', 'sphfinish'], 'sharpen'),
      splat: compile(['splat'], 'main', { COLUMNS: 1 }),
      sphFinish: compile(['waves', 'solid', 'gather', 'sphfinish']),
    });
  }

  /** Sample the rock volume onto the solver grid, smooth it, and work out how much of every cell face is open. */
  private readRock(rockTexture: GPUTextureView, linearSampler: GPUSampler): void {
    const { gpu, kernels, resources, gridSize } = this;
    const { solidDistance, fillLevels } = resources;
    const encoder = gpu.device.createCommandEncoder();
    const pass = encoder.beginComputePass();

    gpu.run(pass, kernels.sampleRock!, { ...resources, solidIn: solidDistance!, rockTexture, linearSampler }, gridSize);

    // Two smoothing passes remove rock details that are too small for the solver. They go there and back again, and
    // `fillLevels` serves as scratch space because nothing else uses it yet.
    gpu.run(pass, kernels.smoothRock!, { ...resources, solidIn: solidDistance!, solidOut: fillLevels! }, gridSize);
    gpu.run(pass, kernels.smoothRock!, { ...resources, solidIn: fillLevels!, solidOut: solidDistance! }, gridSize);

    gpu.run(pass, kernels.openFaces!, { ...resources, solidIn: solidDistance! }, gridSize);
    pass.end();
    gpu.device.queue.submit([encoder.finish()]);
  }

  /** Send the parameter block: waves at the current time, panel settings, step index and pointer. */
  private upload(displayOffset = 0): void {
    const { position, velocity, strength } = this.stir;
    writeWaves(this.paramFloats, this.time, this.waveSize, WAVE_GAIN[this.solver], settings.emission.amount);
    this.paramFloats.set(motionBlock(settings), PARAM_SETTINGS);
    this.paramFloats[PARAM_FOAM_LIFE]! *= FOAM_LIFE[this.solver];
    this.paramFloats[PARAM_SUBSTEP] = this.quality.dt / this.substeps;
    this.paramInts[PARAM_STEP_INDEX] = this.steps;
    this.paramFloats[PARAM_TIME] = this.time;
    this.paramFloats[PARAM_DISPLAY_OFFSET] = displayOffset;
    this.paramFloats[PARAM_CALM_SHARE] = this.calmShare;
    this.paramFloats[PARAM_SEA_STEP] = this.quality.dt / this.calmSubsteps;
    this.paramFloats.set([...position, STIR_RADIUS, ...velocity, strength], PARAM_POINTER);
    const { birthRate, mergeRate, largeGrowth, seedDensity } = settings.foam;
    const last = this.lastGrowth;
    if (
      !last ||
      last.birthRate !== birthRate ||
      last.mergeRate !== mergeRate ||
      last.largeGrowth !== largeGrowth ||
      last.seedDensity !== seedDensity
    ) {
      this.lastGrowth = { birthRate, mergeRate, largeGrowth, seedDensity };
      this.gpu.device.queue.writeBuffer(
        this.resources.controls as GPUBuffer,
        0,
        new Float32Array([birthRate, mergeRate, largeGrowth, seedDensity]),
      );
    }
    this.gpu.device.queue.writeBuffer(this.resources.params as GPUBuffer, 0, this.paramBytes);
  }

  /**
   * Substeps of the SPH solver per step. Pressure travels from particle to particle, so in one substep it can only cross
   * a fraction of a cell. Stiffer water and a finer grid need more of them.
   */
  get substeps(): number {
    const { dx, dt } = this.quality;
    return Math.max(1, Math.ceil((dt * settings.motion.stiffness) / (SOUND_PER_SUBSTEP * dx)));
  }

  /** Back to calm water, just before the first surge. */
  reset(): void {
    this.time = START_TIME;
    this.steps = 0;
    this.waveSize = settings.motion.waves;
    this.calmShare = calmShareAt(this.waveSize);
    this.calmSeaRuns = false;
    this.upload();

    const encoder = this.gpu.device.createCommandEncoder();
    // Everything that would otherwise be carried over from the old run.
    for (const name of [
      'whitewater',
      'pressure',
      'waterLevel',
      'outgoing',
      'foamLayers',
      'wetness',
      'silt',
      'whitewaterHead',
      'mist',
      'mistHead',
      'cellCounts',
    ]) {
      encoder.clearBuffer(this.resources[name] as GPUBuffer);
    }
    this.listAllTiles();

    const pass = encoder.beginComputePass();
    this.gpu.run(pass, this.kernels.clearParticles!, this.resources, linear(this.maxParticles));
    this.gpu.run(
      pass,
      this.kernels[this.solver === 'sph' ? 'sphFillBasin' : 'fillBasin']!,
      this.resources,
      this.gridSize,
    );
    pass.end();
    this.gpu.device.queue.submit([encoder.finish()]);
  }

  /** Have the next step visit the whole grid, because after a restart any cell can hold old values. */
  private listAllTiles(): void {
    const { queue } = this.gpu.device;
    const [width, length, height] = this.tileGridSize;
    const all = Uint32Array.from({ length: width * length * height }, (_, i) => {
      const column = Math.floor(i / height);
      return (column % width) | (Math.floor(column / width) << 10) | ((i % height) << 20);
    });
    queue.writeBuffer(this.resources.tileList as GPUBuffer, 0, all);
    queue.writeBuffer(this.resources.tilesBefore as GPUBuffer, 0, all.fill(1));
    queue.writeBuffer(this.resources.tileArgs as GPUBuffer, 0, new Uint32Array([all.length, 1, 1, 0]));
  }

  /** Run a kernel on every tile near water. */
  private runOnTiles(pass: GPUComputePassEncoder, name: string): void {
    this.gpu.runIndirect(pass, this.kernels[name]!, this.resources, this.resources.tileArgs as GPUBuffer);
  }

  /** Empty the sums of particles to grid, on the tiles that the last transfer can have touched. */
  private wipeGrid(encoder: GPUCommandEncoder): void {
    const pass = encoder.beginComputePass();
    this.runOnTiles(pass, 'wipeTiles');
    pass.end();
  }

  /**
   * Reorder particles in memory by position (a counting sort). Kernels that follow then read and write memory that is
   * close together, which is several times faster than jumping around.
   */
  private sort(encoder: GPUCommandEncoder): void {
    const { gpu, kernels, resources } = this;
    const allParticles = linear(this.maxParticles);
    const allGroups = [Math.ceil(this.binCount / 1024) * 4];

    encoder.clearBuffer(resources.binCounts as GPUBuffer);
    // At the start, deep water is filled with heavy particles already.
    const isMerging = this.solver === 'adaptive' && this.steps > 0;
    if (isMerging) {
      encoder.clearBuffer(resources.activeCells as GPUBuffer);
    }
    const pass = encoder.beginComputePass();
    if (isMerging) {
      gpu.run(pass, kernels.mergeTally!, resources, allParticles);
      gpu.run(pass, kernels.merge!, resources, allParticles);
    }
    // How many particles fall into each bin?
    gpu.run(pass, kernels.sortTally!, resources, allParticles);
    // Turn the counts into the place where each bin starts: sums of groups first, then inside each group.
    gpu.run(pass, kernels.sortGroupSums!, resources, allGroups);
    gpu.run(pass, kernels.sortScan!, resources, [1]);
    gpu.run(pass, kernels.sortSpread!, resources, allGroups);
    gpu.run(pass, kernels.sortFreeCount!, resources, [1]);
    // Copy every particle to the next free place of its bin.
    gpu.run(pass, kernels.sortPlace!, resources, allParticles);
    pass.end();

    // The sorted copies are the current particles from now on.
    [resources.particles, resources.sortedParticles] = [resources.sortedParticles!, resources.particles!];
    [resources.motions, resources.sortedMotions] = [resources.sortedMotions!, resources.motions!];
  }

  /** Improve the pressure by a number of red-black sweeps. `kernel` and `bindings` can be those of the coarse grid. */
  private sweep(
    pass: GPUComputePassEncoder,
    count: number,
    relaxation: number,
    kernel = 'pressureSweep',
    bindings: Resources = this.resources,
  ): void {
    let uniforms = this.halfSweeps.get(relaxation);
    if (!uniforms) {
      uniforms = this.createHalfSweeps(relaxation);
      this.halfSweeps.set(relaxation, uniforms);
    }
    const halves = uniforms.map((sweep) => ({ ...bindings, sweep }));
    // The coarse grid has only full rows. Each colour occupies at most half the blocks (rounded up).
    // Dispatch that bound directly and let excess lanes exit in sor.wgsl, avoiding an indirect launch per half sweep.
    const blocks = kernel === 'coarseSweep' ? [Math.ceil(cellCount(this.volumeSize) / 2)] : undefined;
    for (let i = 0; i < count; i++) {
      halves.forEach((half, color) => {
        if (blocks) {
          this.gpu.run(pass, this.kernels[kernel]!, half, blocks);
        } else {
          this.gpu.runIndirect(pass, this.kernels[kernel]!, half, bindings.sweepArgs as GPUBuffer, color * 16);
        }
      });
    }
  }

  /**
   * Solve pressure with few sweeps, by correcting wide errors on a grid of half the resolution (coarsen.wgsl). The numbers
   * were found by solving recorded equations in many ways. The work is about a third of that of plain sweeps.
   */
  private solveOnTwoGrids(pass: GPUComputePassEncoder): void {
    const { resources } = this;
    this.sweep(pass, 2, 1.5);

    this.sweep(pass, 1, 1.5, 'pressureErrors');
    this.runOnTiles(pass, 'coarsen');
    const coarse = {
      ...resources,
      matrix: resources.coarseMatrix!,
      pressure: resources.coarsePressure!,
    };
    this.sweep(pass, Math.round(this.quality.sweeps / 2), OVER_RELAXATION, 'coarseSweep', coarse);
    this.runOnTiles(pass, 'refine');

    // The correction changes in steps from block to block. Plain sweeps smooth them best.
    this.sweep(pass, 2, 1);
    this.sweep(pass, 2, 1.5);
  }

  /** Whether there is a beach, with sand that the waves can stir up. */
  private get hasSand(): boolean {
    return 'silt' in this.kernels;
  }

  /** Whether foam, spray and bubbles are simulated yet. */
  get hasWhitewater(): boolean {
    return 'emit' in this.kernels;
  }

  /** Attach surface passes compiled while the basin was filling. */
  addKernels(kernels: Kernels): void {
    Object.assign(this.kernels, kernels);
  }

  /** Move the liquid with PIC/APIC: pressure is solved on the grid. */
  private stepGrid(pass: GPUComputePassEncoder): void {
    const { gpu, kernels, resources, gridSize } = this;
    const allParticles = linear(this.maxParticles);
    const run = (name: string, items: readonly number[]) => gpu.run(pass, kernels[name]!, resources, items);

    // Particles to grid, and the forces on the grid
    run('particlesToGrid', allParticles);
    run('listTiles', this.tileGridSize);
    this.runOnTiles(pass, 'fillLevels');
    run('waterLevel', [60]); // 60 sample columns
    if (kernels.backwash) {
      run('backwash', [gridSize[0]]);
    }
    this.runOnTiles(pass, 'gridForces');

    // Only the GPU knows the number of rows. Use indirect dispatch for the larger fine grid.
    this.runOnTiles(pass, 'pressureRows');
    run('sweepArgs', [1]);
    if (this.solver === 'adaptive') {
      this.solveOnTwoGrids(pass);
    } else {
      this.sweep(pass, this.quality.sweeps, OVER_RELAXATION);
    }
    this.runOnTiles(pass, 'applyPressure');

    // Grid to particles, and new water at the open sides
    run('gridToParticles', allParticles);
    if (this.solver === 'adaptive') {
      run('split', allParticles);
    }
    run('topUp', gridSize);
  }

  /** Move the liquid with SPH. Afterwards the grid holds its velocity, as after the grid solver. */
  private stepSph(encoder: GPUCommandEncoder, timestampWrites?: GPUComputePassTimestampWrites): void {
    const { gpu, kernels, resources, gridSize } = this;
    const allParticles = linear(this.maxParticles);
    const groups = Math.ceil((cellCount(gridSize) + 1) / 256);
    const { beginningOfPassWriteIndex, querySet } = timestampWrites ?? {};

    let pass = encoder.beginComputePass({
      timestampWrites: querySet && { querySet, beginningOfPassWriteIndex: beginningOfPassWriteIndex! },
    });
    const run = (name: string, items: readonly number[]) => gpu.run(pass, kernels[name]!, resources, items);

    run('sphLoad', allParticles);
    for (let i = 0; i < this.substeps; i++) {
      // Buffers can only be cleared between passes.
      pass.end();
      encoder.clearBuffer(resources.sphBins as GPUBuffer);
      pass = encoder.beginComputePass();

      run('sphForces', allParticles);
      // One workgroup for each group of 256 bins, and then for each block of 256 groups
      run('sphGroupSums', [groups * 256]);
      run('sphBlockSums', [groups]);
      run('sphScan', [1]);
      run('sphSpread', [groups * 256]);
      run('sphPlace', allParticles);
      run('sphDensity', allParticles);
      run('sphPressure', allParticles);
    }

    // To the grid twice: once to learn the velocity gradients, then again with them, which blurs the flow much less.
    run('sphStore', allParticles);
    run('particlesToGrid', allParticles);
    run('listTiles', this.tileGridSize);
    this.runOnTiles(pass, 'sphGrid');
    run('sphSharpen', allParticles);
    pass.end();
    this.wipeGrid(encoder);
    pass = encoder.beginComputePass();
    run('particlesToGrid', allParticles);
    this.runOnTiles(pass, 'fillLevels');
    run('waterLevel', [60]);
    if (kernels.backwash) {
      run('backwash', [gridSize[0]]);
    }
    this.runOnTiles(pass, 'sphGrid');
    run('sphFinish', allParticles);
    run('sphTopUp', gridSize);
    pass.end();
  }

  /** Substeps of the calm sea per step. */
  private get calmSubsteps(): number {
    const { dx, dt } = this.quality;
    return Math.ceil((CALM_WAVE_SPEED * dt) / (CALM_COURANT * dx));
  }

  /** Let the waves follow the slider, and decide how much of the calm sea shows. */
  private followWaveSize(): void {
    const { dt } = this.quality;
    this.waveSize = approach(this.waveSize, settings.motion.waves, dt, WAVE_TIME);
    this.calmShare = approach(this.calmShare, calmShareAt(this.waveSize), dt, CALM_TIME);
  }

  /** Move the waves of the calm sea. With normal waves there is nothing to do. */
  private stepCalmSea(encoder: GPUCommandEncoder): void {
    const { gpu, kernels, resources, gridSize } = this;
    if (this.calmShare === 0) {
      this.calmSeaRuns = false;
      return;
    }
    const isFirst = !this.calmSeaRuns;
    if (isFirst) {
      // Zeros tell the kernel to begin with flat water, and to look for rock.
      encoder.clearBuffer(resources.calmSea as GPUBuffer);
      this.calmSeaRuns = true;
    }
    const pass = encoder.beginComputePass();
    for (let i = isFirst ? -1 : 0; i < this.calmSubsteps; i++) {
      gpu.run(pass, kernels.calmSea!, resources, [gridSize[0], gridSize[1]]);
      [resources.calmSea, resources.calmSeaNext] = [resources.calmSeaNext!, resources.calmSea!];
    }
    pass.end();
  }

  /** Advance the simulation by one time step. */
  step(timestampWrites?: GPUComputePassTimestampWrites): void {
    const { gpu, kernels, resources, foamMapSize } = this;
    const allParticles = linear(this.maxParticles);
    const allWhitewater = linear(this.maxWhitewater);

    this.followWaveSize();
    this.upload();
    const encoder = gpu.device.createCommandEncoder();
    this.stepCalmSea(encoder);
    const sph = this.solver === 'sph';
    if (!sph && this.steps % SORT_EVERY === 0) {
      this.sort(encoder);
    }

    // These are added up from zero in every step.
    this.wipeGrid(encoder);
    for (const name of ['tilesNow', 'whitewaterCounts', 'pitSpots']) {
      encoder.clearBuffer(resources[name] as GPUBuffer);
    }
    // Here only the counts at the beginning.
    encoder.clearBuffer(resources.tileArgs as GPUBuffer, 0, 4);
    encoder.clearBuffer(resources.matrix as GPUBuffer, 0, 16);
    if (this.solver === 'adaptive') {
      encoder.clearBuffer(resources.coarseMatrix as GPUBuffer, 0, 16);
    }
    encoder.clearBuffer(resources.mistHead as GPUBuffer, 4, 4); // only the count, not the next slot

    if (sph) {
      this.stepSph(encoder, timestampWrites);
    }
    const { endOfPassWriteIndex, querySet } = timestampWrites ?? {};
    const pass = encoder.beginComputePass({
      // The SPH passes before this one have taken the time of the start.
      timestampWrites: sph ? querySet && { querySet, endOfPassWriteIndex: endOfPassWriteIndex! } : timestampWrites,
    });
    const run = (name: string, items: readonly number[]) => gpu.run(pass, kernels[name]!, resources, items);

    if (!sph) {
      this.stepGrid(pass);
    }

    // Whitewater. The foam map must be complete before foam can react to it.
    if (this.hasWhitewater) {
      run('emit', allParticles);
      run('moveMist', linear(MAX_MIST));
      run('countWhitewater', allWhitewater);
      run('foamLayers', foamMapSize);
      run('foamBlur', foamMapSize);
      run('foamPotential', foamMapSize);
      run('moveWhitewater', allWhitewater);
      run('claimSpots', allWhitewater);
      run('packBubbles', allWhitewater);
      run('mergeBubbles', allWhitewater);
    }

    if (this.hasSand) {
      run('silt', this.volumeSize);
      [resources.silt, resources.siltNext] = [resources.siltNext!, resources.silt!];
    }
    gpu.run(pass, kernels.volume!, { ...resources, outputTexture: this.view(this.volumeTexture) }, this.volumeSize);
    pass.end();
    gpu.device.queue.submit([encoder.finish()]);

    this.steps++;
    this.time += this.quality.dt;
  }

  /** Build the surface to draw, and the lists of droplets, foam and bubbles, from the current state. */
  surface(encoder: GPUCommandEncoder, timestampWrites?: GPUComputePassTimestampWrites, displayOffset = 0): void {
    const { gpu, kernels, resources, gridSize, surfaceSize } = this;
    const { queue } = gpu.device;
    const allParticles = linear(this.maxParticles);
    const { width, height, depthOrArrayLayers } = this.occupancyTexture;
    const allBlocks = [width, height, depthOrArrayLayers];

    this.upload(displayOffset);
    encoder.clearBuffer(resources.blocksNow as GPUBuffer);

    // Four draw calls: droplets, foam, a plain count of spray, foam as domes. Each is vertices, instances and two
    // offsets. A sprite has four vertices; the kernels below count the instances. Several specks per foam particle take
    // six vertices each, see foam_corner() in domesize.wgsl.
    const copies = foamCopies(this.maxWhitewater);
    const corners = copies === 1 ? 4 : 6 * copies;
    const drawArgs = new Uint32Array([4, 0, 0, 0, corners, 0, 0, 0, 0, 0, 0, 0, 4, 0, 0, 0]);
    queue.writeBuffer(resources.drawArgs as GPUBuffer, 0, drawArgs);
    // One dispatch per listed block: x is counted on the GPU, y is 2 because a block takes two workgroups.
    queue.writeBuffer(resources.blockArgs as GPUBuffer, 0, new Uint32Array([0, 2, 1, 0]));

    const pass = encoder.beginComputePass({ timestampWrites });
    const runOnListedBlocks = (kernel: Kernel, bindings: Resources) => {
      gpu.runIndirect(pass, kernel, bindings, resources.blockArgs as GPUBuffer);
    };

    // Particles to density, then two smoothing passes. The second also writes the renderer's surface.
    gpu.run(pass, kernels.splat!, resources, allParticles);
    gpu.run(pass, kernels.listBlocks!, resources, allBlocks);
    const { surfaceDensity, surfaceScratch } = resources;
    runOnListedBlocks(kernels.resolve!, resources);
    runOnListedBlocks(kernels.smoothSurface!, {
      ...resources,
      densityIn: surfaceDensity!,
      densityOut: surfaceScratch!,
    });
    runOnListedBlocks(kernels.storeSurface!, {
      ...resources,
      densityIn: surfaceScratch!,
      densityOut: surfaceDensity!,
    });
    gpu.run(
      pass,
      kernels.occupancy!,
      { ...resources, densityIn: surfaceDensity!, outputTexture: this.view(this.occupancyTexture) },
      allBlocks,
    );

    // What is drawn as sprites
    if (this.hasWhitewater) {
      gpu.run(pass, kernels.listDrops!, resources, allParticles);
      gpu.run(pass, kernels.listWhitewater!, resources, linear(this.maxWhitewater));
    }
    pass.end();

    if (gpu.directSurface) {
      return;
    }
    // Rows are padded to 128 voxels. Copy only the part that holds water, rounded up a little.
    encoder.copyBufferToTexture(
      {
        buffer: resources.packedSurface as GPUBuffer,
        bytesPerRow: surfaceSize[0] * 2,
        rowsPerImage: surfaceSize[1],
      },
      { texture: this.surfaceTexture },
      [Math.min(gridSize[0] * 2 + 8, surfaceSize[0]), surfaceSize[1], surfaceSize[2]],
    );
  }

  /** The view of a texture. Always the same object, so that bind groups can be reused. */
  view(texture: GPUTexture): GPUTextureView {
    let view = this.textureViews.get(texture);
    if (!view) {
      view = texture.createView();
      this.textureViews.set(texture, view);
    }
    return view;
  }

  /** Free all GPU memory. The object must not be used afterwards. */
  destroy(): void {
    this.owned.forEach((resource) => resource.destroy());
    this.gpu.forgetBindGroups();
  }
}
