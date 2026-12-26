// Sea state schedule, matching rust/src/waves.rs. The filmed 7.5 s set of surges repeats forever with small variations.
const DIR = [-0.42, 0.907] as const;
const SURGES = [[-1.15, 0.035, 0.17], [-0.02, 0.052, 0.16], [1.52, 0.066, 0.17], [3.05, 0.024, 0.16], [4.42, 0.055, 0.17], [5.75, 0.030, 0.16], [6.85, 0.034, 0.16]] as const;
const PERIOD = 9.4;
export const START_TIME = -2;

let seed = 77;
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
const CHOP = Array.from({ length: 12 }, (_, i) => {
  const lam = 0.10 * (1 + 4.5 * (i / 11) ** 1.5) * (0.9 + 0.2 * rnd()), k = 2 * Math.PI / lam, a = 1.15 * (rnd() * 2 - 1), c = Math.cos(a), s = Math.sin(a);
  return { x: (DIR[0] * c - DIR[1] * s) * k, y: (DIR[0] * s + DIR[1] * c) * k, k, w: Math.sqrt(9.81 * k * Math.tanh(k * 0.3)), a: 0.0105 * lam, p: rnd() * 6.283 };
});

/** Fill the wave part of the parameter block (float offsets into `f`). */
export function writeWaves(f: Float32Array, t: number, size: number, foam: number): void {
  f.set([(t * 5.1 + 0.6) % (2 * Math.PI), (t * 8.3) % (2 * Math.PI), size, foam], 20);
  f.fill(0, 32, 64); let n = 0;
  for (let k = Math.floor((t - 9) / PERIOD); k <= Math.ceil((t + 3) / PERIOD) && n < 8; k++) {
    if (k < 0) continue;
    SURGES.forEach(([t0, a, w], i) => {
      const at = t0 + k * PERIOD, since = t - at; if (since < -2.6 || since > 2.6 || n >= 8) return;
      f.set([since, a * size * (k ? 0.88 + 0.24 * Math.abs(Math.sin(k * 12.9 + i * 4.1)) : 1), w, 0], 32 + 4 * n++);
    });
  }
  CHOP.forEach((c, i) => { f.set([c.x, c.y, c.k, c.w], 64 + 4 * i); f.set([c.a * size, (c.p - c.w * t) % (2 * Math.PI), 0, 0], 112 + 4 * i); });
}
