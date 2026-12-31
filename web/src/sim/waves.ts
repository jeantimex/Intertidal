/*
 * The incoming sea.
 *
 * Three kinds of waves add up:
 *   swell    two slow sine waves that never stop
 *   surges   single big waves at fixed times; they are what breaks over the rocks
 *   chop     twelve short waves in slightly different directions, for a lively surface
 *
 * This file works out what each wave does at the current time. shared/waves.wgsl turns that into height and velocity.
 */

/** Mean direction in which the waves travel, seen from above. Same value as in shared/waves.wgsl. */
const DIRECTION = [-0.42, 0.907] as const;

/** One set of surges: time of arrival in seconds, height in metres, duration in seconds. */
type Surges = readonly (readonly [arrival: number, height: number, duration: number])[];
const SURGES: Surges = [
  [-1.15, 0.035, 0.17],
  [-0.02, 0.052, 0.16],
  [1.52, 0.066, 0.17],
  [3.05, 0.024, 0.16],
  [4.42, 0.055, 0.17],
  [5.75, 0.03, 0.16],
  [6.85, 0.034, 0.16],
];

/**
 * Fewer and taller waves, for a beach on which they rear up and curl over. Each needs a calm moment before it: water that
 * still runs back down the beach holds its foot while the crest runs on.
 */
export const breakers = {
  /** Arrival, height and duration, as in SURGES. */
  surges: [
    [-0.7, 0.1, 0.17],
    [1.5, 0.12, 0.17],
    [3.8, 0.1, 0.17],
    [6.0, 0.12, 0.17],
    [7.9, 0.085, 0.17],
  ] as Surges,
  /** How far they lean forward, 0 to 1: the front of the wave is that much shorter than usual, and its back longer. */
  lean: 0.3,
};

/** Whether the sea sends breakers. A scene decides in `tune`. */
let breaking = false;
export const useBreakers = () => {
  breaking = true;
};

/** The set repeats forever after this many seconds, each time with slightly different heights. */
const PERIOD = 9.4;

/** The simulation starts here, shortly before the first surge. */
export const START_TIME = -2;

/** Below this wave size, surges shrink faster than the other waves. */
const CALM_SURGES = 0.4;

const GRAVITY = 9.81;
const MAX_SURGES = 8;
const CHOP_WAVES = 12;

// Places in the parameter block, counted in floats. The order is that of `Params` in shared/common.wgsl.
const PARAM_SWELL = 20;
const PARAM_SURGE = 32;
const PARAM_CHOP_WAVES = 64;
const PARAM_CHOP_STATE = 112;

/** A tiny random generator with a fixed seed: the sea is the same in every run. */
let seed = 77;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

const CHOP = Array.from({ length: CHOP_WAVES }, (_, i) => {
  // Lengths from about 0.1 m to 0.55 m, more of them short than long, each up to 10 % off.
  const wavelength = 0.1 * (1 + 4.5 * (i / 11) ** 1.5) * (0.9 + 0.2 * random());
  const wavenumber = (2 * Math.PI) / wavelength;
  // Headings up to 1.15 rad to either side of the mean direction.
  const angle = 1.15 * (random() * 2 - 1);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    kx: (DIRECTION[0] * cos - DIRECTION[1] * sin) * wavenumber,
    ky: (DIRECTION[0] * sin + DIRECTION[1] * cos) * wavenumber,
    wavenumber,
    // Frequency of a gravity wave over a sea bed 0.3 m down: longer waves run faster.
    frequency: Math.sqrt(GRAVITY * wavenumber * Math.tanh(wavenumber * 0.3)),
    amplitude: 0.0105 * wavelength,
    phase: random() * 6.283,
  };
});

/**
 * Fill the wave part of the parameter block.
 * @param params the block, seen as floats
 * @param time   simulated time in seconds
 * @param waves  wave size set in the panel, 1 is normal
 * @param gain   further factor on all wave heights
 * @param foam   factor on the amount of whitewater; it shares a vector with the swell
 */
export function writeWaves(params: Float32Array, time: number, waves: number, gain: number, foam: number): void {
  const size = waves * gain;
  // A gentle sea has no sudden surges, only its swell. They fade in up to CALM_SURGES.
  const surgeSize = size * Math.min(waves / CALM_SURGES, 1);

  // Phases stay small, because the GPU has only single precision and large angles would make the waves jitter.
  const fullTurn = 2 * Math.PI;
  params.set([(time * 5.1 + 0.6) % fullTurn, (time * 8.3) % fullTurn, size, foam], PARAM_SWELL);

  // Surges near the current time, from the repeats of the set that can matter now. Unused places stay zero.
  params.fill(0, PARAM_SURGE, PARAM_SURGE + 4 * MAX_SURGES);
  const lean = breaking ? breakers.lean : 0;
  // Every place holds the lean, used or not, because the shaders also take it as a sign of this kind of sea.
  for (let i = 0; i < MAX_SURGES; i++) {
    params[PARAM_SURGE + 4 * i + 3] = lean;
  }
  let used = 0;
  const firstSet = Math.floor((time - 9) / PERIOD);
  const lastSet = Math.ceil((time + 3) / PERIOD);
  for (let set = firstSet; set <= lastSet && used < MAX_SURGES; set++) {
    if (set < 0) {
      continue;
    }
    (breaking ? breakers.surges : SURGES).forEach(([arrival, height, duration], i) => {
      const since = time - (arrival + set * PERIOD);
      if (since < -2.6 || since > 2.6 || used >= MAX_SURGES) {
        return;
      }
      // Use the original schedule for the first set. Later sets vary by up to 12 %.
      const variation = set ? 0.88 + 0.24 * Math.abs(Math.sin(set * 12.9 + i * 4.1)) : 1;
      params.set([since, height * surgeSize * variation, duration, lean], PARAM_SURGE + 4 * used++);
    });
  }

  CHOP.forEach((wave, i) => {
    params.set([wave.kx, wave.ky, wave.wavenumber, wave.frequency], PARAM_CHOP_WAVES + 4 * i);
    const phaseNow = (wave.phase - wave.frequency * time) % fullTurn;
    params.set([wave.amplitude * size, phaseNow, 0, 0], PARAM_CHOP_STATE + 4 * i);
  });
}
