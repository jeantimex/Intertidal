// Everything the panel can tune. At these defaults the picture is the reference one; most values are plain multipliers.

export const DEFAULTS = {
  water: { color: '#1a8d9a', clarity: 1, ripples: 1, reflections: 1 },
  light: { direction: -25.8, height: 51.3, sun: 1, sky: 1 },
  motion: { waves: 1, apic: 1 },
  emission: { amount: 1, openSea: 1, shear: 1, speed: 1 },
  foam: { color: '#e2e9ee', coverage: 1, size: 1, bubbles: 1, cohesion: 1, lifetime: 1, spread: 1 },
  bubbles: { brightness: 1, rise: 1, lifetime: 1 },
  spray: { amount: 1, size: 1, drag: 1 },
};
export type Settings = typeof DEFAULTS;
export const settings: Settings = structuredClone(DEFAULTS);

const linear = (hex: string) => [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
/** Linear ratio of a picked colour to the default one: exactly 1 for the default. */
const ratio = (hex: string, usual: string) => { const a = linear(hex), b = linear(usual); return a.map((v, i) => v / b[i]!); };

const SCATTER = [0.030, 0.310, 0.335], ABSORB = [17.0, 7.0, 6.2];

/** Look of water and foam, laid out like the end of `View` in view.wgsl. */
export function lookBlock({ water, foam, bubbles }: Settings): number[] {
  // Deep water shows scattered light over absorption, so the picked colour scales that quotient. Absorption also shifts a little,
  // away from the picked colour, so rock seen through the water takes on the same tint.
  const pick = ratio(water.color, DEFAULTS.water.color), mean = Math.max((pick[0]! + pick[1]! + pick[2]!) / 3, 1e-3);
  const absorb = ABSORB.map((v, i) => v * Math.min(Math.max(Math.max(pick[i]! / mean, 1e-3) ** -0.5, 0.4), 2.5) / water.clarity);
  const scatter = SCATTER.map((v, i) => v * pick[i]! * (absorb[i]! / ABSORB[i]!));
  // How far that moves the colour of deep water, enlarged to suit pale things such as foam. Added, not multiplied: the default has so little
  // red that a red pick is many times it, which would make patches of thin water glow. Zero at the default colour.
  const shift = pick.map((v, i) => Math.min(Math.max(5 * SCATTER[i]! * 0.75 / ABSORB[i]! * (v - 1), -0.3), 0.35));
  return [...scatter, water.ripples, ...absorb, water.reflections, ...ratio(foam.color, DEFAULTS.foam.color), foam.coverage, ...shift, bubbles.brightness];
}

const SUN = [4.95, 4.75, 4.4], RAD = Math.PI / 180;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
/** Air the sunlight crosses, relative to the sun overhead (Kasten and Young 1989). */
const airMass = (height: number) => 1 / (Math.sin(height * RAD) + 0.50572 * (height + 6.07995) ** -1.6364);

/** Sun and sky, laid out like the end of `View` in view.wgsl. A low sun shines through more air, which takes out blue first. */
export function lightBlock({ light }: Settings): number[] {
  const usual = DEFAULTS.light.height, h = light.height, az = light.direction * RAD, flat = Math.cos(h * RAD); const up = smooth(0, 5, h), more = airMass(h) - airMass(usual);
  const share = [0.045, 0.105, 0.21].map((k) => Math.exp(-k * more) * up * light.sun); const day = smooth(-6, 32, h) / smooth(-6, 32, usual); const slant = 0.35 + 0.65 * Math.sin(h * RAD) / Math.sin(usual * RAD);
  const low = 1 - smooth(4, 30, h); const sky = [0.30, 0.34, 0.46].map((night, i) => (night + (1 - night) * day) * (1 + low * day * [0.10, -0.04, -0.12][i]!) * light.sky);
  // Like a camera or an eye, open up part of the way when the light is weak because of the hour (not because of the strength sliders).
  const lum = (h: number) => 0.45 * smooth(-6, 32, h) + 0.55 * smooth(0, 5, h) * Math.exp(-0.105 * airMass(h)) * Math.sin(Math.max(h, 0) * RAD); const open = Math.min((lum(usual) / Math.max(lum(h), 1e-3)) ** 0.45, 2.2);
  for (const c of [share, sky]) c.forEach((v, i) => { c[i] = v * open; });
  return [Math.sin(az) * flat, Math.cos(az) * flat, Math.sin(h * RAD), 0, ...share.map((v, i) => v * SUN[i]!), 0, ...sky, 0, ...share.map((v) => v * slant), 0, ...[1.5, 0.62, 0.22].map((v) => v * low * smooth(-1, 6, h) * light.sun), 0];
}

/** Sun through one day; `t` runs from sunrise at 0 to sunset at 1. */
export const sunAt = (t: number) => ({ direction: -110 + 220 * t, height: 55 * Math.sin(Math.PI * t) });
export const dayOf = (direction: number) => Math.min(Math.max((direction + 110) / 220, 0.02), 0.98);

/** Behaviour of whitewater and particles, laid out like the end of `Params` in common.wgsl. */
export function motionBlock({ motion, emission, foam, bubbles, spray }: Settings): number[] {
  return [emission.openSea, spray.amount, emission.shear, emission.speed, foam.lifetime, foam.spread, bubbles.lifetime, bubbles.rise, spray.drag, motion.apic, foam.cohesion, 1 - Math.min(motion.waves, 1), foam.bubbles, 0, 0, 0];
}
