export type V3 = [number, number, number];
const add = (a: V3, b: V3, s = 1): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b);

/** Orbit camera around the inlet; the default framing is the film's. */
export class Camera {
  private static readonly HOME = { yaw: 0, pitch: 28 * Math.PI / 180, dist: 1.36, target: [0.95, 0.851, 0.3615] as V3 };
  goal = structuredClone(Camera.HOME); private cur = structuredClone(Camera.HOME); fov = 25 * Math.PI / 180;
  eye!: V3; fwd!: V3; right!: V3; up!: V3;
  constructor() { this.basis(); }
  home(): void { this.goal = structuredClone(Camera.HOME); }
  orbit(dx: number, dy: number): void { this.goal.yaw = clamp(this.goal.yaw - dx * 0.004, -0.75, 0.75); this.goal.pitch = clamp(this.goal.pitch + dy * 0.004, 0.24, 1.35); }
  zoom(f: number): void { this.goal.dist = clamp(this.goal.dist * f, 0.55, 1.75); }
  /** Ease toward the goal; true while still moving. */
  update(dt: number): boolean {
    const { goal: g, cur: c } = this; const k = 1 - Math.exp(-dt * 12); const d = Math.abs(g.yaw - c.yaw) + Math.abs(g.pitch - c.pitch) + Math.abs(g.dist - c.dist);
    if (d === 0) return false; const s = d < 2e-4 ? 1 : k;
    c.yaw += (g.yaw - c.yaw) * s; c.pitch += (g.pitch - c.pitch) * s; c.dist += (g.dist - c.dist) * s; if (s === 1) this.cur = structuredClone(g); this.basis(); return true;
  }
  private basis(): void {
    const { yaw, pitch, dist, target } = this.cur; const cp = Math.cos(pitch);
    this.fwd = [-Math.sin(yaw) * cp, Math.cos(yaw) * cp, -Math.sin(pitch)]; this.right = [Math.cos(yaw), Math.sin(yaw), 0]; this.up = cross(this.right, this.fwd); this.eye = add(target, this.fwd, -dist);
  }
  /** Where the pointer's ray (NDC) meets the horizontal plane z. */
  hit(x: number, y: number, aspect: number, z: number): V3 | null {
    const t = Math.tan(this.fov / 2); const d = add(add(this.fwd, this.right, x * t * aspect), this.up, y * t); if (d[2] > -0.02) return null; return add(this.eye, d, (z - this.eye[2]) / d[2]);
  }
}
