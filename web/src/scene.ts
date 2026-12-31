import { useBreakers } from './sim/waves';
import { DEGREE } from './core/math';
import type { Framing, Limits } from './render/camera';
import type { Quality, Solver } from './sim/sim';
import type { Settings } from './settings';

/** A shoreline, its camera and the simulated seconds to fill before the opening picture. */
export interface Scene {
  /** Name of the shader file with the shape of the rock. */
  terrain: 'terrain' | 'cove' | 'bay' | 'headland';
  framing: Framing;
  limits?: Limits;
  /** Shown while the first seconds are simulated. */
  filling: string;
  warmup: (solver: Solver) => number;
  tune?: (settings: Settings) => void;
}

export const SCENES: Record<'inlet' | 'cove' | 'beach' | 'miniature', Scene> = {
  inlet: {
    terrain: 'terrain',
    framing: { yaw: 0, pitch: 28 * DEGREE, distance: 1.36, target: [0.95, 0.851, 0.3615] },
    filling: 'Filling the inlet',
    warmup: () => 1.6,
    tune(settings) {
      settings.foam.largeGrowth = 0.5;
      settings.foam.color = '#c8d1d7';
    },
  },
  cove: {
    terrain: 'cove',
    framing: { yaw: 0, pitch: 23 * DEGREE, distance: 0.94, target: [1.04, 0.945, 0.34] },
    filling: 'Filling the cove',
    // Open on the incoming crest. SPH needs longer for the initial blanket of foam to clear.
    warmup: (solver) => (solver === 'sph' ? 3.1 : 2.6),
    tune(settings) {
      settings.water = { color: '#739caf', transparency: 1.27, ripples: 0.24, reflections: 1.25, caustics: 1 };
      settings.light = { ...settings.light, direction: -115, height: 48, sun: 1.2, sky: 0.95 };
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
  beach: {
    terrain: 'bay',
    framing: { yaw: 0.1, pitch: 27 * DEGREE, distance: 1.55, target: [1.04, 0.93, 0.355] },
    filling: 'Filling the bay',
    warmup: () => 1.6,
    tune(settings) {
      // Shallow water over white coral sand: the bright blue of the Caribbean.
      settings.water.color = '#0c96e0';
      settings.water.transparency = 1.22;
      // The sun stands behind the viewer's shoulder and lights the faces that the waves hit.
      settings.light = { ...settings.light, direction: -125, height: 46 };
      settings.foam.largeGrowth = 0.5;
      settings.foam.color = '#dfe6de';
    },
  },
  // Not in the panel: this one has a page of its own, miniature.html.
  miniature: {
    terrain: 'headland',
    framing: { yaw: 0.8, pitch: 30 * DEGREE, distance: 6.7, target: [1.02, 0.27, 0.26] },
    limits: { yaw: [-Infinity, Infinity], pitch: [0.1, 1.35], distance: [1.0, 18] },
    filling: 'Filling the bay',
    warmup: () => 2.4,
    tune(settings) {
      settings.water = { color: '#1292f2', transparency: 1.32, ripples: 1.0, reflections: 1.2, caustics: 0.4 };
      settings.light = { ...settings.light, direction: 28, height: 43, sun: 1.35, sky: 1.0 };
      settings.motion.waves = 0.85;
      useBreakers();
      settings.foam.birthRate = 0; // no bubbles large enough to see
      // A touch of green, or sky and sun would tint white foam on blue water violet.
      settings.foam.color = '#dfe6de';
      // Seen from this far away, true to size, a drop would be thinner than a pixel.
      settings.spray.size = 1.35;
    },
  },
};

/**
 * Adapt a level of detail to a scene. Cove needs room for incoming waves in its deeper pool, which it gets without
 * increasing the particle budget.
 */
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
