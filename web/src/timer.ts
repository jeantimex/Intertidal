import type { Gpu } from './gpu';
/** GPU timings (ms) from timestamp queries, read back without stalling. Pairs of begin/end indices. */
export class Timer {
  private set?: GPUQuerySet; private resolveBuf?: GPUBuffer; private read?: GPUBuffer; private busy = false; private used = false; readonly ms: number[];
  constructor(gpu: Gpu, private readonly pairs: number) {
    this.ms = new Array<number>(pairs).fill(0); if (!gpu.timestamps) return; const n = pairs * 2;
    this.set = gpu.device.createQuerySet({ type: 'timestamp', count: n }); this.resolveBuf = gpu.device.createBuffer({ size: n * 8, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }); this.read = gpu.device.createBuffer({ size: n * 8, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  }
  writes(pair: number, which: 'both' | 'begin' | 'end' = 'both'): GPUComputePassTimestampWrites | undefined {
    if (!this.set) return undefined; const w: GPUComputePassTimestampWrites = { querySet: this.set }; if (which !== 'end') w.beginningOfPassWriteIndex = pair * 2; if (which !== 'begin') w.endOfPassWriteIndex = pair * 2 + 1; return w;
  }
  resolve(e: GPUCommandEncoder): void { if (!this.set || this.busy) return; e.resolveQuerySet(this.set, 0, this.pairs * 2, this.resolveBuf!, 0); e.copyBufferToBuffer(this.resolveBuf!, 0, this.read!, 0, this.pairs * 16); this.used = true; }
  collect(): void {
    if (!this.used || this.busy) return; this.busy = true; this.used = false;
    this.read!.mapAsync(GPUMapMode.READ).then(() => { const t = new BigUint64Array(this.read!.getMappedRange()); for (let i = 0; i < this.pairs; i++) { const d = Number(t[i * 2 + 1]! - t[i * 2]!) / 1e6; if (d >= 0 && d < 1000) this.ms[i] = this.ms[i]! ? this.ms[i]! * 0.9 + d * 0.1 : d; } this.read!.unmap(); this.busy = false; }, () => { this.busy = false; });
  }
}
