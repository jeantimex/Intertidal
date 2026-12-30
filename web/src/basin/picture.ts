/*
 * Draws the basin demo: light on the plastic, sunlight through the water, and then the picture itself, in which every
 * pixel follows rays through the water (basinview.wgsl).
 */

import type { Draw, Gpu, Kernel, Resources } from '../core/gpu';
import { linear } from '../core/gpu';
import { DEGREE } from '../core/math';
import { loadEnvironment } from './environment';
import type { View } from './film';
import { BASIN_FACE_COUNT, FACE_COUNT, faceData } from './sink';
import { TANK_SIZE, type Tank } from './tank';

/** Vertical field of view of a wide picture. A narrow one keeps the width instead, up to a point. */
export const FIELD_OF_VIEW = 22.9 * DEGREE;
const WIDE = 16 / 9;

// The same as in faces.wgsl.
const BOUNCE_TILE = 48;
const PHOTON_TILE = 256;
const SHOT_BYTES = 112;

/** Passes of bounce.wgsl until its noise is gone, and how many are made per picture. */
const BOUNCE_PASSES = 96;
const BOUNCE_PASSES_PER_PICTURE = 8;

/** Direction towards the sun, as in daylight.wgsl. */
const SUN = [0.19968, 0.84865, 0.48982] as const;

export class Picture {
  /** Rays per pixel. */
  samples = 2;
  /** Distance between photons in metres. */
  photonSpacing = 0.004;

  private bouncePass = 0;
  private readonly resources: Resources;
  private readonly shotBytes = new ArrayBuffer(SHOT_BYTES);

  private constructor(
    private readonly gpu: Gpu,
    private readonly tank: Tank,
    private readonly context: GPUCanvasContext,
    environmentTexture: GPUTextureView,
    private readonly bounce: Kernel,
    private readonly photons: Kernel,
    private readonly view: Draw,
  ) {
    const { device } = gpu;
    const sampler = (addressModeU: GPUAddressMode) =>
      device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU });
    const faces = faceData();
    this.resources = {
      shot: gpu.uniform('shot', SHOT_BYTES),
      faces: gpu.buffer('faces', faces.byteLength),
      bounceSums: gpu.buffer('bounceSums', FACE_COUNT * BOUNCE_TILE ** 2 * 16),
      photonSums: gpu.buffer('photonSums', FACE_COUNT * PHOTON_TILE ** 2 * 4),
      environmentTexture,
      wrapSampler: sampler('repeat'),
      linearSampler: sampler('clamp-to-edge'),
    };
    device.queue.writeBuffer(this.resources.faces as GPUBuffer, 0, faces);
  }

  static async create(gpu: Gpu, tank: Promise<Tank>, canvas: HTMLCanvasElement): Promise<Picture> {
    const context = canvas.getContext('webgpu')!;
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device: gpu.device, format });
    const scene = ['common', 'records', 'grid', 'sink', 'faces', 'daylight'];
    const [ready, environment, bounce, photons, view] = await Promise.all([
      tank,
      loadEnvironment(gpu),
      gpu.compute([...scene, 'bounce']),
      gpu.compute([...scene, 'tankwater', 'photons']),
      gpu.render([...scene, 'tankwater', 'basinview'], [{ format }]),
    ]);
    return new Picture(gpu, ready, context, environment, bounce, photons, view);
  }

  /** Photons along both sides of a window that covers the whole tank, seen from the sun. */
  private photonGrid(): [number, number] {
    // The axes of the window: `tangents` in daylight.wgsl.
    const level = Math.hypot(SUN[0], SUN[1]);
    const u = [-SUN[1] / level, SUN[0] / level, 0];
    const v = [-SUN[2] * u[1]!, SUN[2] * u[0]!, level];
    return [u, v].map((axis) => {
      const width = TANK_SIZE.reduce((sum, size, i) => sum + size * Math.abs(axis[i]!), 0);
      return Math.ceil(width / this.photonSpacing);
    }) as [number, number];
  }

  /** Tangent of half the vertical field of view for a shape of picture. */
  static tanHalfHeight(aspect: number): number {
    return Math.tan(FIELD_OF_VIEW / 2) * Math.max(1, Math.min(WIDE / aspect, 2.2));
  }

  private upload(camera: View, photonGrid: [number, number]): void {
    const { width, height } = this.context.canvas;
    const floats = new Float32Array(this.shotBytes);
    const ints = new Uint32Array(this.shotBytes);
    const aspect = width / height;
    floats.set([...camera.eye, Picture.tanHalfHeight(aspect), ...camera.right, aspect]);
    floats.set([...camera.up, this.photonSpacing, ...camera.forward], 8);
    ints[15] = this.samples;
    floats.set([width, height], 16);
    ints.set([...photonGrid, FACE_COUNT, BASIN_FACE_COUNT, this.bouncePass], 18);
    this.gpu.device.queue.writeBuffer(this.resources.shot as GPUBuffer, 0, this.shotBytes);
  }

  /** Whether the light on the plastic is still being worked out. */
  get isSettling(): boolean {
    return this.bouncePass < BOUNCE_PASSES;
  }

  /** Improve the light on the plastic. */
  private bounceLight(camera: View): void {
    const { gpu } = this;
    for (let i = 0; i < BOUNCE_PASSES_PER_PICTURE && this.isSettling; i++) {
      this.upload(camera, [0, 0]);
      const encoder = gpu.device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      gpu.run(pass, this.bounce, { ...this.tank.resources, ...this.resources }, linear(FACE_COUNT * BOUNCE_TILE ** 2));
      pass.end();
      gpu.device.queue.submit([encoder.finish()]);
      this.bouncePass++;
    }
  }

  /** Draw. `waterMoved` says that the particles have changed since the last picture. */
  draw(camera: View, waterMoved: boolean): void {
    const { gpu, tank } = this;
    const resources = { ...tank.resources, ...this.resources };
    if (this.isSettling) {
      this.bounceLight(camera);
    }
    const photonGrid = this.photonGrid();
    this.upload(camera, photonGrid);

    const encoder = gpu.device.createCommandEncoder();
    if (waterMoved) {
      tank.surface(encoder);
      encoder.clearBuffer(this.resources.photonSums as GPUBuffer);
      const pass = encoder.beginComputePass();
      gpu.run(pass, this.photons, resources, photonGrid);
      pass.end();
    }
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.context.getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: [0, 0, 0, 1],
        },
      ],
    });
    pass.setPipeline(this.view.pipeline);
    gpu.bind(pass, this.view, resources);
    pass.draw(3);
    pass.end();
    gpu.device.queue.submit([encoder.finish()]);
  }
}
