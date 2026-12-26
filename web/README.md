# Intertidal: real-time WebGPU version

The same inlet, waves and look as the offline film in [`../rust`](../rust), simulated and rendered live in the browser. No runtime dependencies.

```sh
npm install
npm run dev      # development server
npm run build    # type-check and build to dist/
npm run preview  # serve the build
```

Needs a browser with WebGPU and a reasonably capable graphics card. If it runs slowly, lower **Simulation** or **Resolution**; `?quality=low` starts on the lowest setting.

| Input | Action |
|---|---|
| Drag / scroll or pinch | Orbit / zoom |
| Right-drag or Shift-drag | Stir the water |
| `1` to `4` | Beauty, Clay, Particles, Wetness |
| Drag the divider | In any view but Beauty: compare Beauty (left) with that view (right); double-click to centre |
| Space, `R`, `C`, `S`, `H` | Pause, restart, reset camera, settings, hide everything |

## How it works

Everything below runs in compute and fragment shaders in `src/shaders/`; TypeScript only schedules it.

1. **Liquid** (`sim.ts`): particles carry velocity and its gradient (APIC) to a staggered grid and back. Pressure is solved with red-black over-relaxation, starting from the previous step, with partly open cells at the rock and a sub-cell free surface. A periodic counting sort keeps particles near each other in memory, which makes the transfers several times faster.
2. **Whitewater**: where surface water shears hard, foam, spray and bubbles are born. They turn into one another as they cross the surface, and crowded foam pushes itself apart into rafts.
3. **Surface**: particles are splatted into a density grid at twice the simulation resolution, smoothed and ray-marched, with 8³ blocks to skip empty space.
4. **Rock** (`terrain.wgsl`): a signed distance field baked to a 3D texture at start-up, with fine detail added where rays land. While the camera rests, 24 jittered samples accumulate and are then reused.
5. **Shading** (`shade.wgsl`): refraction, coloured absorption, scattering from bubbles, reflections, wet and dry rock, then foam, droplets, bloom and tone mapping.

| Simulation setting | Cell size | Liquid particles (limit) | Foam and spray (limit) |
|---|---|---|---|
| Low | 16 mm | 0.8 M | 0.7 M |
| Medium | 12 mm | 1.9 M | 1.4 M |
| High | 9.5 mm | 3.7 M | 2.0 M |
| Ultra | 8 mm | 6.0 M | 2.6 M |

The film uses 6 mm cells and about 11 M particles. The wave schedule is the film's, repeated with small variations. There is no sound.
