# Intertidal

**[Open the live demo](https://jeantimex.github.io/Intertidal/) · [Explore Cove](https://jeantimex.github.io/Intertidal/?scene=cove) · [Visit the lighthouse](https://jeantimex.github.io/Intertidal/?scene=lighthouse) · [Read the simulation guide](docs/README.md)**

Intertidal simulates waves breaking against basalt in real time with WebGPU. Stir the water, watch the foam gather in the backwash, then pause a wave to see the droplets and bubbles that make up the picture.

[![A wave breaking over the rocks in Inlet](docs/images/inlet.jpg)](https://jeantimex.github.io/Intertidal/)

## Explore the water

Open the demo in a browser with WebGPU enabled. **Inlet** starts with a wave moving through a narrow channel. **Cove** brings the camera down to the foam over a pebble bed. **Lighthouse** steps back to a whole piece of coast on a wooden table, where foam draws out into fine threads.

[![Foam and refracted sunlight over the pebble bed in Cove](docs/images/cove.jpg)](https://jeantimex.github.io/Intertidal/?scene=cove)

[![A block of sea with a cliff, a beach and a lighthouse on a wooden table](docs/images/lighthouse.jpg)](https://jeantimex.github.io/Intertidal/?scene=lighthouse)

Turn off the lights in the room with **L**, and the lamp of the lighthouse sweeps over the waves.

[![The lighthouse at night, its beam glittering on the water](docs/images/lighthouse-night.jpg)](https://jeantimex.github.io/Intertidal/?scene=lighthouse&light=off)

Switch between the three scenes at the bottom of the screen. Drag to orbit. Release while moving to glide, or hold still before lifting to stop. Scroll or pinch to zoom. Right-drag or Shift-drag to stir the water. Press **Space** to freeze a wave, then try the five views. Drag the divider to compare each view with Beauty.

| 1 · Beauty | 2 · Clay | 3 · Particles | 4 · Wetness | 5 · Mesh |
|---|---|---|---|---|
| ![Shaded water](docs/images/view-beauty.jpg) | ![Foam relief](docs/images/view-clay.jpg) | ![Droplets and bubbles](docs/images/view-particles.jpg) | ![Wet rock and water depth](docs/images/view-wetness.jpg) | ![Surface resolution](docs/images/view-mesh.jpg) |

Press **S** to open the settings of the water and choose a solver. Adaptive PIC/APIC is the default. Try PIC/APIC to keep the same particle mass throughout the water, or SPH to see how waves behave when neighbouring particles exchange forces directly.

## Run locally

Use Node.js 24 and npm. From the repository root, run

```sh
cd web
npm ci
npm run dev
```

Open the local URL printed by Vite. Run `npm run build` to create a production build in `web/dist/`. The [web guide](web/README.md) covers controls, quality settings, tests and deployment.

## How it works

TypeScript schedules the simulation and rendering passes. WGSL compute shaders move the liquid, generate whitewater and reconstruct the surface. The renderer then shades the water, rock, foam and spray.

| Topic | What to look for |
|---|---|
| [Overview and views](docs/overview.md) | Follow one wave through all five views. |
| [PIC/APIC](docs/pic-apic.md) and [SPH](docs/sph.md) | Compare grid pressure with particle interactions. |
| [Waves](docs/waves.md) | See how an incoming surge reaches the rocks. |
| [Whitewater](docs/whitewater.md) | Trace trapped air from underwater bubbles to surface foam. |
| [Rendering](docs/rendering.md) | See how particle density becomes a continuous water surface. |
| [Caustics](docs/caustics.md) | Follow sunlight from the moving surface to the pebbles in three animated diagrams. |
| [Lighthouse](docs/lighthouse.md) | Turn foam into fine threads, and see what each foam setting does. |
| [Implementation](docs/implementation.md) | Find simulation parameters, limitations and the corresponding source files. |

![A close look at bubbles in Cove](docs/images/foam-bubbles.jpg)

## Credits and license

Created by [Yong Su](https://github.com/jeantimex) and released under the [MIT license](LICENSE). See [CITATION.cff](CITATION.cff) for citation details.

- Thanks to [Kyle McDonald](https://github.com/kylemcdonald) for [demonstrating direct writes to a 3D surface texture](https://github.com/kylemcdonald/Intertidal/tree/fast-ultra), which saves memory and speeds up surface reconstruction on supported GPUs.
- The SPH solver builds on the approach in Sebastian Lague’s [Fluid-Sim](https://github.com/SebLague/Fluid-Sim) (MIT).
- The room light [Lebombo](https://polyhaven.com/a/lebombo) and the wood [Oak Veneer 01](https://polyhaven.com/a/oak_veneer_01) of the lighthouse scene are by [Poly Haven](https://polyhaven.com) (CC0).
- [This simulation by @tuzuminami](https://x.com/tuzuminami/status/2136673791803543788) inspired the project. The [reading list](docs/reading.md) covers the research behind the methods.
