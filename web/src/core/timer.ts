/*
 * Measures how long the GPU takes for each part of a frame.
 *
 * The CPU cannot tell, because it only hands over the work and carries on. The panel shows the total, and the parts
 * when the pointer rests on it.
 */

import type { Gpu } from './gpu';

/** A timestamp is a 64-bit number of nanoseconds. */
const TIMESTAMP_BYTES = 8;
/** Every measurement has a beginning and an end. */
const PAIR = 2;

/**
 * GPU timings in milliseconds. The GPU writes the time at the beginning and end of a pass, and the numbers are read back
 * later without waiting for them. Does nothing where timestamps are not supported.
 */
export class Timer {
  /** Smoothed duration of each measurement in milliseconds. */
  readonly ms: number[];

  private querySet?: GPUQuerySet;
  private resolveBuffer?: GPUBuffer;
  private readback?: GPUBuffer;
  /** A readback is on its way. */
  private busy = false;
  /** New timings were copied and wait to be read. */
  private recorded = false;

  constructor(
    gpu: Gpu,
    private readonly pairs: number,
  ) {
    this.ms = Array.from({ length: pairs }, () => 0);
    if (!gpu.timestamps) {
      return;
    }
    const count = pairs * PAIR;
    this.querySet = gpu.device.createQuerySet({ type: 'timestamp', count });
    // Queries cannot be copied into a buffer that the CPU can read, so there is one in between.
    this.resolveBuffer = gpu.device.createBuffer({
      size: count * TIMESTAMP_BYTES,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
    this.readback = gpu.device.createBuffer({
      size: count * TIMESTAMP_BYTES,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
  }

  /**
   * What to pass to `beginComputePass` or `beginRenderPass`. A measurement over several passes begins in one and ends in
   * another.
   */
  writes(pair: number, which: 'both' | 'begin' | 'end' = 'both'): GPUComputePassTimestampWrites | undefined {
    if (!this.querySet) {
      return undefined;
    }
    const writes: GPUComputePassTimestampWrites = { querySet: this.querySet };
    if (which !== 'end') {
      writes.beginningOfPassWriteIndex = pair * PAIR;
    }
    if (which !== 'begin') {
      writes.endOfPassWriteIndex = pair * PAIR + 1;
    }
    return writes;
  }

  /** Record the copy of this frame's timestamps. Call before submitting. */
  resolve(encoder: GPUCommandEncoder): void {
    if (!this.querySet || this.busy) {
      return;
    }
    const count = this.pairs * PAIR;
    encoder.resolveQuerySet(this.querySet, 0, count, this.resolveBuffer!, 0);
    encoder.copyBufferToBuffer(this.resolveBuffer!, 0, this.readback!, 0, count * TIMESTAMP_BYTES);
    this.recorded = true;
  }

  /** Ask for the numbers. Call after submitting; `ms` changes when they arrive. */
  collect(measured: readonly boolean[], onSample?: (durations: number[]) => void): void {
    if (!this.recorded || this.busy) {
      return;
    }
    this.busy = true;
    this.recorded = false;

    this.readback!.mapAsync(GPUMapMode.READ).then(
      () => {
        const durations = onSample ? ([] as number[]) : undefined;
        const times = new BigUint64Array(this.readback!.getMappedRange());
        for (let i = 0; i < this.pairs; i++) {
          // Query slots keep their previous values on frames that skipped the pass.
          if (!measured[i]) {
            continue;
          }
          const elapsed = Number(times[i * PAIR + 1]! - times[i * PAIR]!) / 1e6;
          // Now and then a driver returns nonsense, such as an end before the beginning. Skip those.
          if (elapsed >= 0 && elapsed < 1000) {
            if (durations) {
              durations[i] = elapsed;
            }
            // A running average, so that the display does not flicker.
            this.ms[i] = this.ms[i]! ? this.ms[i]! * 0.9 + elapsed * 0.1 : elapsed;
          }
        }
        this.readback!.unmap();
        this.busy = false;
        if (durations) {
          onSample?.(durations);
        }
      },
      () => {
        this.busy = false;
      },
    );
  }
}
