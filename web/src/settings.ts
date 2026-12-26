// Everything the panel can tune. At these defaults the picture is the reference one; most values are plain multipliers.

export const DEFAULTS = {
  water: { color: '#1a8d9a', clarity: 1, ripples: 1, reflections: 1 },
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

/** Behaviour of whitewater and particles, laid out like the end of `Params` in common.wgsl. */
export function motionBlock({ motion, emission, foam, bubbles, spray }: Settings): number[] {
  return [emission.openSea, spray.amount, emission.shear, emission.speed, foam.lifetime, foam.spread, bubbles.lifetime, bubbles.rise, spray.drag, motion.apic, foam.cohesion, 1 - Math.min(motion.waves, 1), foam.bubbles, 0, 0, 0];
}
