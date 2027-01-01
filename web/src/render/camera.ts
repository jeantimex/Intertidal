/*
 * The camera: it circles around a point in the inlet and eases towards where the user wants it.
 *
 * Drags turn the camera directly. Zoom, returning home and the glide after release ease toward a goal. The renderer
 * reads the position and the three axes. World space has x to the right, y into the inlet and z up, in metres.
 */

import { clamp, DEGREE } from '../core/math';

export type Vec3 = [number, number, number];

/** a + b * scale */
const add = (a: Vec3, b: Vec3, scale = 1): Vec3 => [a[0] + b[0] * scale, a[1] + b[1] * scale, a[2] + b[2] * scale];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Radians per pixel of dragging. */
const ORBIT_SPEED = 0.004;
/** How quickly the camera follows, per second. At 12 it covers 63 % of the way in 1/12 s. */
const FOLLOW_RATE = 12;
/** How long recent pointer motion contributes to a flick, in milliseconds. */
const GLIDE_MS = 50;
const MAX_GLIDE_PIXELS = 72;

/** Limits that keep the camera above the water and in front of the rocks: the scene has no back side. */
const COAST_LIMITS: Limits = { yaw: [-0.75, 0.75], pitch: [0.24, 1.35], distance: [0.55, 1.75] };

/** Smallest and largest values that the user can reach. */
export type Limits = Record<'yaw' | 'pitch' | 'distance', readonly [number, number]>;

/** Orbit angles in radians, distance and target in metres. Positive pitch looks down. */
export interface Framing {
  yaw: number;
  pitch: number;
  distance: number;
  target: Vec3;
}

export class Camera {
  /** Where the camera is going. Change this to move it. */
  goal: Framing;
  /** Where it is now. */
  private current: Framing;
  private dragged = false;
  private glideX = 0;
  private glideY = 0;
  private lastMove = 0;

  /** Vertical field of view. */
  fov = 25 * DEGREE;

  // Position and axes in world space, worked out from `current`.
  eye!: Vec3;
  forward!: Vec3;
  right!: Vec3;
  up!: Vec3;

  constructor(
    private readonly framing: Framing,
    private readonly limits: Limits = COAST_LIMITS,
  ) {
    this.current = structuredClone(this.framing);
    this.goal = structuredClone(this.framing);
    this.updateAxes();
  }

  /** Go back to the default framing. */
  home(): void {
    this.goal = structuredClone(this.framing);
  }

  /** A new touch catches the camera where it is, without interrupting zoom. */
  beginDrag(): void {
    this.goal.yaw = this.current.yaw;
    this.goal.pitch = this.current.pitch;
    this.glideX = this.glideY = 0;
  }

  drag(dx: number, dy: number, time: number): void {
    // Only the release glide is filtered. Apply the full movement before the next frame.
    const keep = Math.exp((this.lastMove - time) / GLIDE_MS);
    this.glideX = this.glideX * keep + dx;
    this.glideY = this.glideY * keep + dy;
    this.lastMove = time;
    this.orbit(dx, dy);
    this.current.yaw = this.goal.yaw;
    this.current.pitch = this.goal.pitch;
    this.updateAxes();
    this.dragged = true;
  }

  releaseDrag(time: number): void {
    const age = time - this.lastMove;
    const length = Math.hypot(this.glideX, this.glideY);
    if (age < 2 * GLIDE_MS && length > 1) {
      const scale = Math.min(1, MAX_GLIDE_PIXELS / length) * Math.exp(-age / GLIDE_MS);
      this.orbit(this.glideX * scale, this.glideY * scale);
    }
    this.glideX = this.glideY = 0;
  }

  private orbit(dx: number, dy: number): void {
    this.goal.yaw = clamp(this.goal.yaw - dx * ORBIT_SPEED, ...this.limits.yaw);
    this.goal.pitch = clamp(this.goal.pitch + dy * ORBIT_SPEED, ...this.limits.pitch);
  }

  /** Multiply the distance; below 1 moves closer. */
  zoom(factor: number): void {
    this.goal.distance = clamp(this.goal.distance * factor, ...this.limits.distance);
  }

  /** Ease toward the goal. Returns true while still moving, because the renderer can keep the rock picture otherwise. */
  update(dt: number): boolean {
    const { goal, current } = this;
    // A direct drag needs a fresh rock picture even when the goal is already reached.
    const dragged = this.dragged;
    this.dragged = false;
    const remaining =
      Math.abs(goal.yaw - current.yaw) +
      Math.abs(goal.pitch - current.pitch) +
      Math.abs(goal.distance - current.distance);
    if (remaining === 0) {
      return dragged;
    }

    // An exponential approach looks the same at any frame rate, but never quite arrives. Jump over the last bit.
    const arrives = remaining < 2e-4;
    const share = arrives ? 1 : 1 - Math.exp(-dt * FOLLOW_RATE);
    current.yaw += (goal.yaw - current.yaw) * share;
    current.pitch += (goal.pitch - current.pitch) * share;
    current.distance += (goal.distance - current.distance) * share;
    if (arrives) {
      this.current = structuredClone(goal);
    }
    this.updateAxes();
    return true;
  }

  private updateAxes(): void {
    const { yaw, pitch, distance, target } = this.current;
    const level = Math.cos(pitch); // length of the forward axis seen from above
    this.forward = [-Math.sin(yaw) * level, Math.cos(yaw) * level, -Math.sin(pitch)];
    this.right = [Math.cos(yaw), Math.sin(yaw), 0];
    this.up = cross(this.right, this.forward);
    this.eye = add(target, this.forward, -distance);
  }

  /**
   * Where the ray through a point of the screen meets the horizontal plane at height `z`.
   * @param x      across the screen, -1 at the left edge and 1 at the right
   * @param y      up the screen, -1 at the bottom and 1 at the top
   * @param aspect width of the screen divided by its height
   * @returns null for a ray that points at the sky or runs almost level
   */
  hit(x: number, y: number, aspect: number, z: number): Vec3 | null {
    const halfHeight = Math.tan(this.fov / 2);
    const ray = add(add(this.forward, this.right, x * halfHeight * aspect), this.up, y * halfHeight);
    if (ray[2] > -0.02) {
      return null;
    }
    return add(this.eye, ray, (z - this.eye[2]) / ray[2]);
  }
}
