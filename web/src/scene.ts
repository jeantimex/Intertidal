/*
 * The scenes. All of them run the same water, foam and renderer; what makes them different is listed here and nowhere else.
 *
 * To add one, write a shader file with the shape of its rock and an entry in SCENES.
 */

import { useBreakers } from './sim/waves';
import { DEGREE } from './core/math';
import inletPicture from './ui/loading/backdrop.webp?url';
import lighthousePicture from './ui/loading/lighthouse.webp?url';
import type { Framing, Limits } from './render/camera';
import type { Quality, Solver } from './sim/sim';
import type { Settings } from './settings';

/** A shoreline, its camera and the simulated seconds to fill before the opening picture. */
export interface Scene {
  /** Name on the screen. */
  name: string;
  /** Blurred still behind the loading screen. */
  picture: string;
  /** Shader files with the shape of the rock. The last one holds the formula, the others what it needs. */
  rock: string[];
  /** Shader files with the look of the ground and of what stands on it. Scenes without sand or buildings use empty stand-ins. */
  ground: string[];
  /** Shader file with the height of a sandy beach, if there is one. Waves stir up its sand and seep into it. */
  beach?: string;
  /** Seen from close by: single bubbles, pebbles and focused sunlight on the bed are drawn. `COVE` in the shaders. */
  isCloseUp?: boolean;
  /** A block cut out of the world that stands on a table, in a room with a light switch. `DIORAMA` in the shaders. */
  isBlock?: boolean;
  /** Foam gathers in fine white threads, as it looks from afar, instead of rafts of bubbles. `FILAMENTS` in the shaders. */
  hasThreads?: boolean;
  framing: Framing;
  limits?: Limits;
  /** Shown while the first seconds are simulated. */
  filling: string;
  warmup: (solver: Solver) => number;
  tune?: (settings: Settings) => void;
}

export const SCENES = {
  inlet: {
    name: 'Inlet',
    picture: inletPicture,
    rock: ['terrain'],
    ground: ['nosand', 'openstage'],
    framing: { yaw: 0, pitch: 28 * DEGREE, distance: 1.36, target: [0.95, 0.851, 0.3615] },
    filling: 'Filling the inlet',
    warmup: () => 1.6,
    tune(settings) {
      settings.foam.largeGrowth = 0.5;
      settings.foam.color = '#c8d1d7';
    },
  },
  cove: {
    name: 'Cove',
    picture: inletPicture,
    rock: ['pebbles', 'cove'],
    ground: ['nosand', 'openstage'],
    isCloseUp: true,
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
  lighthouse: {
    name: 'Lighthouse',
    picture: lighthousePicture,
    rock: ['plot', 'sandbar', 'stones', 'headland'],
    ground: ['sandbar', 'sand', 'plot', 'stage'],
    beach: 'sandbar',
    isBlock: true,
    hasThreads: true,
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
} satisfies Record<string, Scene>;
export type SceneName = keyof typeof SCENES;

/**
 * Adapt a level of detail to a scene. A close-up needs room for incoming waves in its deeper pool, which it gets without
 * increasing the particle budget.
 */
export function sceneQuality(scene: Scene, solver: Solver, base: Quality): Quality {
  if (!scene.isCloseUp || solver !== 'apic') {
    return base;
  }

  // Eight particles per full cell. The 240 Hz presets need more headroom for
  // top-ups during a surge. Keep the time step so playback can reach 120 fps.
  const volume = base.dt < 1 / 120 ? 0.9 : 0.76;
  const dx = Math.max(base.dx, Math.cbrt((8 * volume) / base.particles));
  return { ...base, dx };
}
