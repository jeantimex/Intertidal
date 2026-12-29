import { DEGREE } from './core/math';
import type { Framing } from './render/camera';
import type { Quality, Solver } from './sim/sim';
import type { Settings } from './settings';

/** A shoreline, its camera and the simulated seconds to fill before the opening picture. */
export interface Scene {
  terrain: 'terrain' | 'cove' | 'glacier';
  /** Shown while the water fills in. */
  filling: string;
  framing: Framing;
  warmup: (solver: Solver) => number;
  tune?: (settings: Settings) => void;
}

export const SCENES: Record<'inlet' | 'cove' | 'glacier', Scene> = {
  inlet: {
    terrain: 'terrain',
    filling: 'Filling the inlet',
    framing: { yaw: 0, pitch: 28 * DEGREE, distance: 1.36, target: [0.95, 0.851, 0.3615] },
    warmup: () => 1.6,
  },
  cove: {
    terrain: 'cove',
    filling: 'Filling the cove',
    framing: { yaw: 0, pitch: 23 * DEGREE, distance: 0.94, target: [1.04, 0.945, 0.34] },
    // Open on the incoming crest. SPH needs longer for the initial blanket of foam to clear.
    warmup: (solver) => (solver === 'sph' ? 3.1 : 2.6),
    tune(settings) {
      settings.water = { color: '#739caf', transparency: 1.27, ripples: 0.24, reflections: 1.25, caustics: 1 };
      settings.light = { direction: -115, height: 48, sun: 1.2, sky: 0.95 };
      settings.motion.waves = 0.72;
      settings.emission.openSea = 0.62;
      settings.bubbles.brightness = 0.55;
      settings.foam = {
        color: '#d1dce2',
        size: 1.01,
        bubbles: 2.0,
        coverage: 1.05,
        lifetime: 0.88,
        cohesion: 1.54,
        spread: 1.47,
      };
    },
  },
  glacier: {
    terrain: 'glacier',
    filling: 'Filling the fjord',
    // Low over the water and with a wide lens, so that the ice towers up and leaves room for the sky.
    framing: {
      yaw: 0,
      pitch: 5 * DEGREE,
      distance: 1.8,
      target: [0.95, 1.1, 0.62],
      fov: 40 * DEGREE,
      pitchLimits: [0.03, 0.9],
      yawLimit: 0.45,
    },
    warmup: () => 1.6,
    tune(settings) {
      settings.water = { color: '#2388a6', transparency: 0.8, ripples: 1.1, reflections: 1.15, caustics: 0 };
      settings.light = { direction: 108, height: 11, sun: 1.75, sky: 1.05 };
      settings.motion.waves = 0.8;
    },
  },
};

/** Leave room for incoming waves in the larger pools of Cove and Glacier without increasing the particle budget. */
export function sceneQuality(scene: keyof typeof SCENES, solver: Solver, base: Quality): Quality {
  // The adaptive solver needs just a little more room in Glacier.
  if (scene === 'glacier' && solver === 'adaptive') {
    return { ...base, dx: base.dx * 1.06 };
  }
  if (scene === 'inlet' || solver !== 'apic') {
    return base;
  }

  // Cubic metres of water to make room for, with eight particles per full cell. The 240 Hz presets of Cove need more
  // headroom for top-ups during a surge. Keep the time step so playback can reach 120 fps.
  const coveVolume = base.dt < 1 / 120 ? 0.9 : 0.76;
  const volume = scene === 'cove' ? coveVolume : 0.66;
  const dx = Math.max(base.dx, Math.cbrt((8 * volume) / base.particles));
  return { ...base, dx };
}
