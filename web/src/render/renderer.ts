/*
 * Draws one picture from the state of the simulation.
 *
 * A picture is made of passes that each write into a texture for the next one:
 *
 *   rock     find the rock behind every pixel and shade it, dry and wet
 *   water    find the water in front of it
 *   foam     draw every foam speck and add them up into a sheet
 *   domes    draw the bubbles that are large enough to see
 *   shade    put rock, water and foam together; this is where the views (Beauty, Clay, ...) differ
 *   points   Particles view only: every whitewater particle as a dot
 *   mist     fine spray, as faint streaks
 *   drops    droplets in the air, over everything else
 *   post     glow, sharpening, tone and colours for the screen
 *
 * Rock is by far the most expensive to shade, but it never moves. Its picture is kept and refined while the camera
 * rests, and carried along while it moves (see shaders/rock/rock.wgsl).
 */

import type { Camera } from './camera';
import type { Draw, Gpu, Resources } from '../core/gpu';
import { foamCopies, MAX_MIST, OpenSea, seaFiles, type Sim } from '../sim/sim';
import { lightBlock, lookBlock, settings } from '../settings';
import type { Scene } from '../scene';
import { RockVolume } from './rock';
import { loadRoom } from './room/room';

/** The views, in the order of their numbers. The shaders use the same numbers. */
export const MODES = ['Beauty', 'Clay', 'Particles', 'Wetness', 'Mesh'] as const;
const PARTICLES_VIEW = 2;

/** Slightly shifted rock samples that are averaged while the camera rests, to smooth edges. */
const ROCK_SAMPLES = 24;
/** Samples the image is taken to be worth when the camera stops, so that it settles instead of starting over. */
const HISTORY = 6;
/** Each frame shades one rock tile in this many (see rock.wgsl); at rest every tile still gets all its samples. */
const TURNS = 8;
/** Largest lean of the split line, as horizontal per vertical: 17 degrees. */
const SPLIT_LEAN = Math.tan((17 * Math.PI) / 180);

/** Colours before tone mapping. Half floats, because glints are many times brighter than white. */
const HDR: GPUTextureFormat = 'rgba16float';
const DISTANCE: GPUTextureFormat = 'r32float';

// World-space sunlight grid, independent of the camera and render resolution.
const LIGHT_GRID = [384, 320] as const;
const LIGHT_SCALE = 3;
const LIGHT_FIELD: [number, number] = [LIGHT_GRID[0] / 2, LIGHT_GRID[1] / 2];
const VIEW_BYTES = 304;
const POST_BYTES = 32;

// Where each draw call starts in `drawArgs`, in bytes. Sim.surface() lists what they are.
const DROPS_ARGS = 0;
const FOAM_ARGS = 16;
const DOMES_ARGS = 48;

/**
 * The i-th number of the Halton sequence. Its points cover the space between 0 and 1 evenly, however many are taken,
 * which makes them better sample positions than random ones.
 */
const halton = (index: number, base: number) => {
  let fraction = 1;
  let result = 0;
  while (index > 0) {
    fraction /= base;
    result += fraction * (index % base);
    index = Math.floor(index / base);
  }
  return result;
};

/** Shader files that all pipelines of the scene share. */
const BASE_FILES = ['common', 'view'];

/** Targets of a pipeline that simply writes its colours. */
const into = (...formats: GPUTextureFormat[]) => formats.map((format) => ({ format }));

/** Wait for a set of pipelines. */
const collect = async (pending: Record<string, Promise<Draw>>): Promise<Record<string, Draw>> =>
  Object.fromEntries(await Promise.all(Object.entries(pending).map(async ([name, draw]) => [name, await draw])));

/** A vec3 takes the space of a vec4 in WGSL. The fourth number is free for something else. */
const cameraBlock = (camera: Camera) => [...camera.eye, 0, ...camera.forward, 0, ...camera.right, 0, ...camera.up, 0];

interface Target {
  texture: GPUTexture;
  view: GPUTextureView;
}

interface PassOptions {
  /** Name of the depth buffer to test against. */
  depth?: string;
  /** Draw over what is already there instead of clearing first. */
  keep?: boolean;
  /** Take the number of instances from this buffer, at this offset. */
  indirect?: [GPUBuffer, number];
  /** Draw this many sprites. */
  sprites?: number;
  strip?: [vertices: number, rows: number];
  timestampWrites?: GPURenderPassTimestampWrites;
}

export class Renderer {
  /** The chosen view, as an index into MODES. */
  mode = 0;
  /** Fraction of the width, from the left, that stays Beauty when another view is chosen. */
  split = 0.36;
  /** The sun is drifting by itself: slowly enough for the kept rock picture to follow. */
  drifting = false;
  /** Shade fewer rock tiles per frame, by this factor: 1, 2 or 4. More than 1 is for slow graphics chips. */
  tileSaving = 1;
  /** Only for jittered samples. Reprojecting a moving view needs the usual depth refresh rate. */
  refinementSaving = 1;
  /** Size of the picture before it is scaled to the screen. */
  width = 0;
  height = 0;

  readonly rock: RockVolume;
  readonly linearSampler: GPUSampler;
  /** Done when the pipelines for rock and water are ready. */
  readonly compiled: Promise<void>;

  private pipelines!: Record<string, Draw>;
  private targets: Record<string, Target> = {};
  /** Light and table of the room around the miniature. Empty for scenes under the open sky. */
  private room: Resources = {};
  private readonly viewUniform: GPUBuffer;
  private readonly postUniform: GPUBuffer;

  // The kept rock picture. Two sets of textures take turns: one is read while the other is written.
  /** Which of the two sets was written last. */
  private latest = 0;
  /** Keep a fixed schedule for one complete jitter sample across all tiles. */
  private tileTurns = TURNS;
  private tilePhase = 0;
  private rockSamples = 0;
  /** Frames since the picture was last invalid. */
  private restingFrames = 0;
  /** Camera of the last rock pass, if its picture can be reused. */
  private previousCamera: number[] | null = null;
  /** How many samples the reused picture counts for. */
  private history = 0;
  /** Counts frames in motion, so that the tiles take turns. */
  private turn = 0;
  /** What the kept picture was made with. If either changes, it is no longer right. */
  private seenRockVersion = 0;
  private seenLight = '';

  /**
   * Starts compiling right away, but does not wait: the rock can be baked and the simulation can run in the meantime.
   * Wait for `compiled` before the first call of `frame`. `format` is that of the canvas.
   */
  constructor(
    private readonly gpu: Gpu,
    format: GPUTextureFormat,
    private readonly terrain: Scene['terrain'],
  ) {
    // Shaders compile in the order in which they are asked for, and the rock is needed first.
    this.rock = new RockVolume(gpu, terrain);
    const pipelines = Renderer.compile(gpu, format, terrain);
    const room = terrain === 'headland' ? loadRoom(gpu) : {};
    this.compiled = Promise.all([pipelines, room]).then((results) => {
      [this.pipelines, this.room] = results;
    });
    this.viewUniform = gpu.uniform('view', VIEW_BYTES);
    this.postUniform = gpu.uniform('post', POST_BYTES);
    this.linearSampler = gpu.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
      addressModeW: 'clamp-to-edge',
    });
  }

  /** Pipelines for rock and water, which the first picture needs. */
  private static compile(
    gpu: Gpu,
    screenFormat: GPUTextureFormat,
    terrain: Scene['terrain'],
  ): Promise<Record<string, Draw>> {
    const constants = { COVE: Number(terrain === 'cove') };
    // Sand, buildings and the sides of a block. Scenes without them get empty stand-ins.
    const extras = {
      terrain: ['nosand', 'openstage'],
      cove: ['nosand', 'openstage'],
      bay: ['bayshore', 'sand', 'openstage'],
      headland: ['sandbar', 'sand', 'plot', 'stage'],
    }[terrain];
    const box = terrain === 'headland' ? 'blockbox' : 'rockbox';
    const rock = [box, ...extras, 'rockfield', 'pebbles', 'mineral'];
    const water = [...BASE_FILES, 'grid', ...seaFiles(terrain), ...rock, 'water'];
    const views = ['capshape', 'caplight', 'capwire', 'beauty', 'clay', 'particles', 'wetness', 'wireframe', 'mesh'];

    return collect({
      // Takes longest, so it goes first.
      shade: gpu.render(
        [...water, 'focus', 'ripples', 'surf', 'waterlook', ...views, 'seathreads', 'shade'],
        into(HDR),
        {
          constants,
        },
      ),
      rock: gpu.render(
        [...BASE_FILES, ...rock, terrain === 'headland' ? 'table' : 'notable', 'terrain', 'rock'],
        into(HDR, HDR, HDR, DISTANCE),
        { constants },
      ),
      water: gpu.render([...water, 'waterg'], into(HDR, DISTANCE), { constants }),
      ...(terrain === 'cove'
        ? {
            lightField: gpu.render([...water, 'lightfield'], into(HDR), {
              constants: { WIDTH: LIGHT_FIELD[0], HEIGHT: LIGHT_FIELD[1] },
            }),
            caustics: gpu.render(
              [...BASE_FILES, 'focus', 'caustics'],
              [
                {
                  format: 'r16float',
                  blend: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: {} },
                },
              ],
              {
                vs: 'vs',
                strip: true,
                vertexConstants: { COLS: LIGHT_GRID[0], ROWS: LIGHT_GRID[1], SCALE: LIGHT_SCALE },
              },
            ),
          }
        : {}),
      post: gpu.render(['post'], into(screenFormat), {
        constants: { ...constants, SHARPNESS: terrain === 'headland' ? 0.55 : 0 },
      }),
    });
  }

  /** Compile foam, bubbles, droplets and glow while the basin fills. */
  async addWhitewater(): Promise<void> {
    const { gpu } = this;

    // Ways to combine a sprite with what is already there. `add` and `over` leave the alpha channel alone.
    const keepAlpha: GPUBlendComponent = { srcFactor: 'zero', dstFactor: 'one' };
    const add: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: keepAlpha };
    const over: GPUBlendState = {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
      alpha: keepAlpha,
    };
    // Colours that are already multiplied by their alpha.
    const layer: GPUBlendState = {
      color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
      alpha: keepAlpha,
    };
    // Foam adds up its coverage in colour, and keeps the highest bubble in alpha.
    const addKeepHighest: GPUBlendState = {
      color: add.color,
      alpha: { operation: 'max', srcFactor: 'one', dstFactor: 'one' },
    };

    const whitewater = [...BASE_FILES, 'records'];
    const bubbles = [...whitewater, 'grid', 'domesize', 'calmheight', 'pitsize'];
    const constants = { COVE: Number(this.terrain === 'cove'), BLOCK: Number(this.terrain === 'headland') };
    const sprite = { vs: 'vs', fs: 'fs', strip: true, vertexConstants: constants };
    // Fine threads need finer specks.
    const soft = { SOFT: this.terrain === 'headland' ? 1.7 : 2.6 };

    const pipelines = await collect({
      foam: gpu.render([...bubbles, 'pores', 'foam'], [{ format: HDR, blend: addKeepHighest }], {
        ...sprite,
        constants: soft,
        vertexConstants: { ...constants, ...soft },
      }),
      domes: gpu.render([...whitewater, 'grid', 'pitsize', 'capshape', 'calmheight', 'pits'], into(HDR), {
        ...sprite,
        depth: true,
        constants,
      }),
      mist: gpu.render([...whitewater, 'droplet', 'mist'], [{ format: HDR, blend: layer }], sprite),
      drops: gpu.render([...whitewater, 'drops'], [{ format: HDR, blend: over }], { ...sprite, constants }),

      // Blurs shrink the picture first, then smooth it along one axis at a time.
      shrinkFoam: gpu.render(['blur'], into('r16float'), { fs: 'down' }),
      blurFoamX: gpu.render(['blur'], into('r16float'), { constants: { AXIS: 0 } }),
      blurFoamY: gpu.render(['blur'], into('r16float'), { constants: { AXIS: 1 } }),
      shrinkBright: gpu.render(['blur'], into(HDR), { fs: 'down', constants: { BRIGHT: 1 } }),
      blurBrightX: gpu.render(['blur'], into(HDR), { constants: { AXIS: 0 } }),
      blurBrightY: gpu.render(['blur'], into(HDR), { constants: { AXIS: 1 } }),

      points: gpu.render([...bubbles, 'pores', 'foam'], [{ format: HDR, blend: add }], {
        vs: 'vs_points',
        fs: 'points',
        strip: true,
      }),
    });
    Object.assign(this.pipelines, pipelines);
  }

  get hasWhitewater(): boolean {
    return 'foam' in this.pipelines;
  }

  /**
   * Lean of the split line (horizontal per vertical): to the right on the left half, to the left on the right half. It
   * swings through upright in the middle, and straightens near the sides so either view can fill the screen.
   */
  slope(aspect: number): number {
    const most = 2 * aspect * Math.min(this.split, 1 - this.split);
    const lean = SPLIT_LEAN * Math.sin(2 * Math.PI * this.split);
    return Math.max(-most, Math.min(most, lean));
  }

  /** Create the textures anew when the size of the picture changes. */
  resize(width: number, height: number): void {
    if (width === this.width && height === this.height) {
      return;
    }
    this.width = width;
    this.height = height;
    this.restingFrames = 0;
    this.previousCamera = null;
    Object.values(this.targets).forEach(({ texture }) => texture.destroy());
    this.targets = {};

    /** A divisor of the picture size, or fixed dimensions for world-space maps. */
    const create = (name: string, format: GPUTextureFormat, size: number | number[] = 1) => {
      const texture = this.gpu.device.createTexture({
        label: name,
        size: typeof size === 'number' ? [Math.ceil(width / size), Math.ceil(height / size)] : size,
        format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
      });
      this.targets[name] = { texture, view: texture.createView() };
    };

    for (const i of [0, 1]) {
      // The kept rock picture: colour when dry, colour when wet, clay shading, distance
      create(`rockDry${i}`, HDR);
      create(`rockWet${i}`, HDR);
      create(`rockMisc${i}`, HDR);
      create(`rockDistance${i}`, DISTANCE);
      // Scratch space for the blurs
      create(`foamWide${i}`, 'r16float', 4);
      create(`bloom${i}`, HDR, 4);
    }
    if (this.terrain === 'cove') {
      create('lightField', HDR, LIGHT_FIELD);
      create(
        'caustics',
        'r16float',
        LIGHT_GRID.map((n) => n * LIGHT_SCALE),
      );
    }
    create('normals', HDR); // of the water; alpha is 1 where there is any
    create('distance', DISTANCE); // to water or rock, whichever is closer
    create('foam', HDR);
    create('domes', HDR);
    create('domesDepth', 'depth32float');
    create('hdr', HDR); // the finished picture before tone mapping
  }

  /** Record one pass. `outputs` are names of targets, or views such as that of the canvas. */
  private pass(
    encoder: GPUCommandEncoder,
    draw: Draw,
    bindings: Resources,
    outputs: (string | GPUTextureView)[],
    options: PassOptions = {},
  ): void {
    const { depth, keep, indirect, sprites, timestampWrites } = options;
    const pass = encoder.beginRenderPass({
      timestampWrites,
      colorAttachments: outputs.map((output) => ({
        view: typeof output === 'string' ? this.targets[output]!.view : output,
        loadOp: keep ? ('load' as const) : ('clear' as const),
        storeOp: 'store' as const,
        clearValue: [0, 0, 0, 0],
      })),
      depthStencilAttachment: depth
        ? { view: this.targets[depth]!.view, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' }
        : undefined,
    });
    pass.setPipeline(draw.pipeline);
    this.gpu.bind(pass, draw, bindings);
    if (indirect) {
      pass.drawIndirect(...indirect);
    } else if (options.strip) {
      pass.draw(...options.strip);
    } else if (sprites) {
      pass.draw(4, sprites);
    } else {
      pass.draw(3); // one triangle that covers the picture
    }
    pass.end();
  }

  /** Decide how much of the kept rock picture is still right. */
  private checkRockPicture(moved: boolean, light: string): void {
    // Another rock: nothing can be reused.
    if (this.seenRockVersion !== this.rock.version) {
      this.seenRockVersion = this.rock.version;
      this.restingFrames = 0;
      this.previousCamera = null;
    }
    // Other light: nothing can be reused either, unless it changes so slowly that the difference cannot be seen.
    if (this.seenLight !== light) {
      this.seenLight = light;
      this.restingFrames = 0;
      if (!this.drifting) {
        this.previousCamera = null;
      }
    }
    // Another camera: the picture is looked up at its old place on the screen.
    if (moved) {
      this.restingFrames = 0;
    }
    if (this.restingFrames === 0) {
      this.history = this.previousCamera ? HISTORY : 0;
      this.tilePhase = 0;
      this.rockSamples = 0;
    }
  }

  /** Even with a stationary camera, successive pictures refine the rock until every tile is done. */
  get refiningRock(): boolean {
    return this.restingFrames === 0 || this.rockSamples < ROCK_SAMPLES;
  }

  /** Send camera, light and look of this frame, in the order of `View` in view.wgsl. */
  private uploadView(sim: Sim | OpenSea, camera: Camera, light: number[], samples: number, tilePhase: number): void {
    // The size of a pixel at a distance of 1 m.
    const pixelSize = (2 * Math.tan(camera.fov / 2)) / this.height;
    const jitter = samples ? [halton(samples, 2) - 0.5, halton(samples, 3) - 0.5] : [0, 0];
    // With fewer whitewater particles, their specks are drawn larger to cover the same area.
    const speckScale = Math.sqrt(2.5e6 / (sim.maxWhitewater * foamCopies(sim.maxWhitewater)));
    const previousCamera = this.previousCamera ?? cameraBlock(camera);

    const data = new Float32Array([
      ...camera.eye,
      sim.time,
      ...camera.forward,
      sim instanceof OpenSea ? 0 : this.mode,
      ...camera.right,
      pixelSize,
      ...camera.up,
      samples,
      this.width,
      this.height,
      ...jitter,
      0.00095 * speckScale * settings.foam.size, // radius of a foam speck in metres
      0.85 * settings.spray.size, // factor on the radius of droplets
      this.split * this.width,
      this.slope(this.width / this.height),
      ...previousCamera.with(3, this.history).with(7, tilePhase).with(15, this.tileTurns),
      ...lookBlock(settings),
      ...light,
    ]);
    this.gpu.device.queue.writeBuffer(this.viewUniform, 0, data);
  }

  /**
   * Record all passes of one picture.
   * @param moved      whether the camera has moved since the last picture
   * @param output     where to draw, usually the canvas
   * @param outputSize its size in pixels, which can be larger than that of the picture
   * @param timestamps for measuring: the rock, and from the first pass after it to the last
   * @returns the tile saving factor for refinement, zero for motion, or undefined for a cached rock
   */
  frame(
    encoder: GPUCommandEncoder,
    sim: Sim | OpenSea,
    camera: Camera,
    moved: boolean,
    output: GPUTextureView,
    outputSize: [number, number],
    timestamps?: Record<'rock' | 'first' | 'last', GPURenderPassTimestampWrites>,
  ): number | undefined {
    const { pipelines } = this;
    const preview = sim instanceof OpenSea;
    const target = (name: string) => this.targets[name]!.view;

    const focusSun =
      !preview &&
      !!pipelines.caustics &&
      settings.water.caustics > 0 &&
      settings.light.sun > 0 &&
      settings.light.height > 0 &&
      (this.mode === 0 || this.split > 0);
    const light = lightBlock(settings, focusSun);
    this.checkRockPicture(moved, JSON.stringify(settings.light));

    // All tiles must see the same jitter and averaging weight once each. Change the number of
    // turns only between samples. During movement the first, unjittered pass repeats every frame.
    const drawRock = this.refiningRock;
    const refining = drawRock && this.rockSamples > 0;
    if (drawRock && this.tilePhase === 0) {
      // Keep the first corrective sample after a turn on the original schedule. It fixes carried depths.
      const saving = this.rockSamples > 1 ? Math.max(this.tileSaving, this.refinementSaving) : this.tileSaving;
      this.tileTurns = TURNS * saving;
    }
    const phase = this.rockSamples ? this.tilePhase : this.turn++ % this.tileTurns;
    this.uploadView(sim, camera, light, this.rockSamples, phase);
    this.gpu.device.queue.writeBuffer(
      this.postUniform,
      0,
      new Float32Array([
        ...outputSize,
        preview ? 0 : this.mode,
        this.split,
        this.slope(outputSize[0] / outputSize[1]),
        0,
        0,
        0,
      ]),
    );

    const common: Resources = {
      ...sim.resources,
      ...this.room,
      view: this.viewUniform,
      linearSampler: this.linearSampler,
      rockTexture: this.rock.view,
      surfaceTexture: preview ? sim.empty : sim.view(sim.surfaceTexture),
      occupancyTexture: preview ? sim.empty : sim.view(sim.occupancyTexture),
      volumeTexture: preview ? sim.empty : sim.view(sim.volumeTexture),
    };

    // Rock, until it has all its samples
    if (drawRock) {
      const from = this.latest;
      const to = 1 - from;
      this.pass(
        encoder,
        pipelines.rock!,
        {
          ...common,
          previousDry: target(`rockDry${from}`),
          previousWet: target(`rockWet${from}`),
          previousMisc: target(`rockMisc${from}`),
          previousDepth: target(`rockDistance${from}`),
          previousNormals: target('normals'),
        },
        [`rockDry${to}`, `rockWet${to}`, `rockMisc${to}`, `rockDistance${to}`],
        { timestampWrites: timestamps?.rock },
      );
      this.latest = to;
      this.restingFrames++;
      if (this.rockSamples > 0) {
        this.tilePhase++;
      }
      if (this.rockSamples === 0 || this.tilePhase === this.tileTurns) {
        this.rockSamples++;
        this.tilePhase = 0;
      }
      this.previousCamera = cameraBlock(camera);
    }

    // Water in front of the rock
    const rockDepthTexture = target(`rockDistance${this.latest}`);
    this.pass(encoder, pipelines.water!, { ...common, rockDepthTexture }, ['normals', 'distance'], {
      timestampWrites: timestamps?.first,
    });

    // Foam and bubbles, hidden where water or rock is closer
    const drawArgs = sim.resources.drawArgs as GPUBuffer;
    const sprites = { ...common, depthTexture: target('distance') };
    const hasWhitewater = !preview && this.hasWhitewater;
    if (hasWhitewater) {
      this.pass(encoder, pipelines.foam!, sprites, ['foam'], { indirect: [drawArgs, FOAM_ARGS] });

      // A wide blur of the foam tells a single speck from the middle of a thick sheet
      this.pass(encoder, pipelines.shrinkFoam!, { ...common, src: target('foam') }, ['foamWide0']);
      this.pass(encoder, pipelines.blurFoamX!, { ...common, src: target('foamWide0') }, ['foamWide1']);
      this.pass(encoder, pipelines.blurFoamY!, { ...common, src: target('foamWide1') }, ['foamWide0']);

      this.pass(encoder, pipelines.domes!, { ...sprites, normalTexture: target('normals') }, ['domes'], {
        depth: 'domesDepth',
        indirect: [drawArgs, DOMES_ARGS],
      });
    }

    if (focusSun) {
      this.pass(encoder, pipelines.lightField!, common, ['lightField']);
      this.pass(encoder, pipelines.caustics!, { ...common, lightField: target('lightField') }, ['caustics'], {
        strip: [2 * (LIGHT_GRID[0] + 1), LIGHT_GRID[1]],
      });
    }

    // Everything together
    this.pass(
      encoder,
      pipelines.shade!,
      {
        ...common,
        causticTexture: target(focusSun ? 'caustics' : 'foam'),
        dryTexture: target(`rockDry${this.latest}`),
        wetTexture: target(`rockWet${this.latest}`),
        miscTexture: target(`rockMisc${this.latest}`),
        rockDepthTexture,
        normalTexture: target('normals'),
        depthTexture: target('distance'),
        foamTexture: target('foam'),
        foamWideTexture: target('foamWide0'),
        domeTexture: target('domes'),
      },
      ['hdr'],
    );
    if (hasWhitewater) {
      if (this.mode === PARTICLES_VIEW) {
        this.pass(encoder, pipelines.points!, sprites, ['hdr'], { keep: true, indirect: [drawArgs, FOAM_ARGS] });
      }
      this.pass(encoder, pipelines.mist!, sprites, ['hdr'], { keep: true, sprites: MAX_MIST });
      this.pass(encoder, pipelines.drops!, sprites, ['hdr'], { keep: true, indirect: [drawArgs, DROPS_ARGS] });

      // The glow around bright spots
      this.pass(encoder, pipelines.shrinkBright!, { ...common, src: target('hdr') }, ['bloom0']);
      this.pass(encoder, pipelines.blurBrightX!, { ...common, src: target('bloom0') }, ['bloom1']);
      this.pass(encoder, pipelines.blurBrightY!, { ...common, src: target('bloom1') }, ['bloom0']);
    }

    // To the screen
    this.pass(
      encoder,
      pipelines.post!,
      {
        hdr: target('hdr'),
        bloom: target('bloom0'),
        linearSampler: this.linearSampler,
        post: this.postUniform,
      },
      [output],
      { timestampWrites: timestamps?.last },
    );
    return refining ? this.tileTurns / TURNS : drawRock ? 0 : undefined;
  }
}
