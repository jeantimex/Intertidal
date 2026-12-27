/*
 * Counts live particles for the display in the corner of the page.
 *
 * The GPU keeps these counts anyway, for its own use: the number of free particle slots, and how many foam specks and
 * droplets to draw. This file only copies them back.
 */

import type { Gpu } from '../core/gpu';
import type { Sim } from './sim';

export interface Counts {
  /** Liquid particles. */
  water: number;
  /** Foam and bubbles. */
  foam: number;
  /** Droplets in the air. */
  spray: number;
}

/**
 * Reads the number of live particles back from the GPU without stalling it. Waiting for the answer would stop the
 * picture, so the numbers arrive a few frames late, and a new request is only made when the last one is done.
 */
export class Census {
  private readonly readback: GPUBuffer;
  private busy = false;

  constructor(gpu: Gpu) {
    this.readback = gpu.device.createBuffer({
      label: 'census',
      size: 64,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
  }

  /**
   * Record the copy into `encoder`. Call the returned function after submitting; it asks for the data and hands the
   * counts to `done`. Returns undefined while an earlier request is still on its way.
   */
  take(encoder: GPUCommandEncoder, sim: Sim, done: (counts: Counts) => void): (() => void) | undefined {
    if (this.busy) {
      return undefined;
    }
    this.busy = true;

    const { maxParticles } = sim;
    // The first word is the number of unused particle slots, the second that of fine droplets. The arguments of the draw
    // calls go behind them, at word 4.
    encoder.copyBufferToBuffer(sim.resources.freeSlots as GPUBuffer, 0, this.readback, 0, 4);
    encoder.copyBufferToBuffer(sim.resources.mistHead as GPUBuffer, 4, this.readback, 4, 4);
    encoder.copyBufferToBuffer(sim.resources.drawArgs as GPUBuffer, 0, this.readback, 16, 48);

    return () => {
      this.readback.mapAsync(GPUMapMode.READ).then(
        () => {
          const words = new Uint32Array(this.readback.getMappedRange());
          // Each draw call has four words and the second is the number of instances: 4 + 4 + 1 and 4 + 8 + 1.
          const counts = { water: maxParticles - words[0]!, foam: words[9]!, spray: words[13]! + words[1]! };
          this.readback.unmap();
          this.busy = false;
          done(counts);
        },
        () => {
          this.busy = false;
        },
      );
    };
  }
}
