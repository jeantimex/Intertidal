import { DEGREE } from './core/math';
import type { Framing } from './render/camera';
import type { Quality, Solver } from './sim/sim';
import type { Settings } from './settings';

/** A shoreline, its camera and the simulated seconds to fill before the opening picture. */
export interface Scene {
  terrain: 'terrain' | 'cove';
  framing: Framing;
  warmup: (solver: Solver) => number;
  tune?: (settings: Settings) => void;
}

export const SCENES: Record<'inlet' | 'cove', Scene> = {
  inlet: {
    terrain: 'terrain',
    framing: { yaw: 0, pitch: 28 * DEGREE, distance: 1.36, target: [0.95, 0.851, 0.3615] },
    warmup: () => 1.6,
    tune(settings) {
      settings.foam.largeGrowth = 0.5;
      settings.foam.color = '#c8d1d7';
    },
  },
  cove: {
    terrain: 'cove',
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
        ...settings.foam,
        color: '#bbc6cc',
        size: 1.01,
        bubbles: 1.0,
        mergeRate: 1.7,
        largeGrowth: 2,
        coverage: 1.05,
        lifetime: 0.88,
        cohesion: 1.54,
        spread: 1.47,
      };
    },
  },
};

/** Leave room for incoming waves in Cove's deeper pool without increasing the particle budget. */
export function sceneQuality(scene: keyof typeof SCENES, solver: Solver, base: Quality): Quality {
  if (scene !== 'cove' || solver !== 'apic') {
    return base;
  }

  // Eight particles per full cell. The 240 Hz presets need more headroom for
  // top-ups during a surge. Keep the time step so playback can reach 120 fps.
  const volume = base.dt < 1 / 120 ? 0.9 : 0.76;
  const dx = Math.max(base.dx, Math.cbrt((8 * volume) / base.particles));
  return { ...base, dx };
}
