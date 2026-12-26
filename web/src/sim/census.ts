import type { Gpu } from '../core/gpu';
import type { Sim } from './sim';

export interface Counts { water: number; foam: number; spray: number }
/** Reads the number of live particles back from the GPU without stalling it. */
export class Census {
  private readonly buf: GPUBuffer; private busy = false;
  constructor(gpu: Gpu) { this.buf = gpu.device.createBuffer({ label: 'census', size: 64, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }); }
  /** Record the copy; call the returned function after submitting. */
  take(e: GPUCommandEncoder, sim: Sim, done: (c: Counts) => void): (() => void) | undefined {
    if (this.busy) return undefined; this.busy = true; const { maxP } = sim;
    e.copyBufferToBuffer(sim.res.dead as GPUBuffer, 0, this.buf, 0, 4); e.copyBufferToBuffer(sim.res.draw as GPUBuffer, 0, this.buf, 16, 48);
    return () => { this.buf.mapAsync(GPUMapMode.READ).then(() => { const u = new Uint32Array(this.buf.getMappedRange()); const c = { water: maxP - u[0]!, foam: u[9]!, spray: u[13]! }; this.buf.unmap(); this.busy = false; done(c); }, () => { this.busy = false; }); };
  }
}
