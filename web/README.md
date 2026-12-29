# Intertidal: real-time WebGPU version

The same inlet, waves and look as the offline film in [`../rust`](../rust), simulated and rendered live in the browser. The only runtime dependency is [lil-gui](https://lil-gui.georgealways.com) for the control panel.

```sh
npm install
npm run dev      # development server
npm run build    # type-check and build to dist/
npm run preview  # serve the build
npm run check    # regression check in headless Chrome, about a minute
npm run check -- --preview  # exercise the loading screen and camera handoff
npm run check -- --tiles    # compare rock refinement schedules on identical water
npm run check -- --packed   # force the surface buffer fallback
npm run check:inlet # check foam and bubbles on startup and at the first breaking wave
npm run check:cove  # capture the cove and check water and foam coverage (also accepts -- --lite)
npm run visual   # compare simulation and pictures with an earlier commit, a few minutes
npm run bench    # compare the speed with that commit
npm run pace     # try the automatic slow-down on imagined devices
npm run format   # lay out all code with Prettier
npm run lint     # look for mistakes with oxlint; lint:fix repairs what it can
```

Every push to `main` that changes this folder is built and published to [GitHub Pages](https://jeantimex.github.io/Intertidal/) by [`deploy.yml`](../.github/workflows/deploy.yml).

Needs a browser with WebGPU. It starts with the adaptive solver, **Detail** Lite on iPhones and Android phones or Medium elsewhere, and **Resolution** Auto, which shrinks the picture when frames come late. Choose a different preset in the settings (the gear at the top left). An explicit choice in the address overrides the device default, for example `?view=mesh&detail=high&resolution=100&solver=sph`.

In **Simulation**, set **Scene** to **Cove** or open `?scene=cove` for a closer view of a wave washing across a pebble bed. **Inlet** is the original scene and remains the default. Switching scenes reloads the page and starts a fresh simulation. Cove spends longer filling the pool so foam is already present in the opening frame. Press **C** to return to the selected camera and **H** to hide the controls.

The Cove screenshot check saves four pairs of Beauty and Clay frames in `node_modules/.visual/cove/` over four simulated seconds. Run `node test/cove.mjs --apic --high` to also check that the smoothed water level stays within 5 cm of the target.

| Input | Action |
|---|---|
| Drag / scroll or pinch | Orbit / zoom |
| Right-drag or Shift-drag | Stir the water |
| `1` to `5` | Beauty, Clay, Particles, Wetness, Mesh |
| Drag the divider | In any view but Beauty: compare Beauty (left) with that view (right); double-click to centre |
| Space, `R`, `C`, `S`, `H` | Pause, restart, reset camera, open or close the settings, hide everything |

The panel also switches between the liquid solvers (PIC/APIC, its faster adaptive variant, and SPH) and tunes the water (color, transparency, PIC to APIC, or stiffness and viscosity with SPH), the sun (direction, height, strength, or a day cycle), and how whitewater forms and looks. A low **Wave size** gives a calm sea with drifting foam, and 0 clear water. Double-click a row to put its default back; changed values are tinted.

## How it works

The [main README](../README.md) explains the simulation in depth, with formulas and pictures. This is the short version.

Everything below runs in compute and fragment shaders; TypeScript only schedules it.

| Folder | Holds |
|---|---|
| `src/core/` | WebGPU helper, GPU timing, keeping up on slow chips (`pace.ts`), small math helpers |
| `src/sim/` | Solver schedule, wave schedule, particle count |
| `src/ui/`, `src/settings.ts` | Control panel; every tunable value and its default |
| `src/render/` | Frame passes, rock volume, camera |
| `src/shaders/rock/` | Rock shape, baking, rock pass |
| `src/shaders/solver/`, `sph/` | The liquid solvers: PIC/APIC with its adaptive variant, and SPH |
| `src/shaders/whitewater/`, `surface/` | Foam and spray, the drawn water surface |
| `src/shaders/views/` | One file per view; `shade.wgsl` only picks between them |
| `src/shaders/shared/`, `post/` | Particle layouts, grid lookup, camera, light and noise; bloom and tone mapping |
| `vite.config.mjs` | Leaves shader comments out of the published build |
| `test/` | `npm run check` (with `-- --sph` or `-- --adaptive` for the other solvers): floating rock, rock distances, water level, every view, shader errors. `visual` and `bench` compare with the commit in `test/baseline.json`; `-- --apic` or `-- --sph` picks one solver, and `npm run visual -- --accept` makes the last commit the new baseline |

**Loading.** Most of the first visit goes into compiling shaders. The page compiles the rock and liquid passes first. The rock bake samples the terrain heights once per column and reuses them for every slice. On a slow first visit, the camera becomes interactive once the rock and rendering passes are ready. The open-sea waves cover the inlet until the simulated surface takes over. The liquid runs its first 1.6 simulated seconds while the remaining surface passes compile (`Sim.compileSurface`). Foam, spray and glow can join after the first picture (`Sim.compileWhitewater`, `Renderer.addWhitewater`). Later visits can use the browser and graphics driver caches.

**Frame rate.** The panel counts pictures submitted to the GPU. Once the rocks have settled, the canvas keeps its last picture between water steps unless the camera, lighting, view or settings change. At normal speed on Medium, a stationary view therefore draws 60 pictures per second even on a 120 Hz display. Phones allow at most two unfinished pictures during playback. On Lite with a stationary camera and fixed sun, phones refine the rocks alongside water updates at normal speed or slower. The same samples may take longer to finish. Pausing still lets the rocks settle.

At normal playback speed Lite advances water 30 times per second. Camera movement and rock refinement can keep drawing even when water is paused. Add `?stats=1` and open the panel to compare submitted FPS with pictures containing water updates. Each one-second window also shows the longest gap between animation callbacks (excluding gaps of a second or more) and the longest time from starting a draw to receiving GPU queue completion (Finish). This includes CPU work and queued frames. Neither measure tells when the display presented a picture.

When GPU timestamps are available, diagnostics show average milliseconds per simulation step, surface rebuild, render excluding rock, and rock pass. A dash means there was no sample for that stage in the window. Pausing hides the step and surface times.

After an intended change to the rock, store its new reference picture with `npm run check -- --update`.

1. **Liquid** (`sim/sim.ts`): particles carry velocity and its gradient (APIC) to a staggered grid and back. Pressure is solved with red-black over-relaxation, starting from the previous step, with partly open cells at the rock and a sub-cell free surface. A periodic counting sort keeps particles near each other in memory, so each workgroup can add up its own small window of the grid in local memory before writing it. Grid passes visit only tiles near water. Pressure rows are packed in the same order. By default, deep particles are merged four to one and split again near the surface, and a coarse grid speeds up the pressure solve; `?solver=apic` does without both. With `?solver=sph`, particles are sorted by cell in every substep and push their neighbours directly instead; the result is then added to the same grid for everything that follows.
2. **Whitewater**: air is trapped where streams run into each other or a crest tumbles, more so the faster the water moves (after [Ihmsen et al. 2012](https://cg.informatik.uni-freiburg.de/publications/2012_CGI_sprayFoamBubbles.pdf)). It goes down as bubbles, rises (big ones fast, fine ones slowly) and becomes foam at the surface. Only foam at the surface ages: a hard crash leaves foam that lasts longer, thick foam drains slowly, and a thin film tears into holes. The larger bubbles push each other apart and are drawn as real spheres seated in the water (`domes.wgsl`), so only their caps show.
3. **Surface**: particles are splatted into a density grid at twice the simulation resolution, smoothed and ray-marched. Only 8³ blocks near water are built or searched. On devices with `texture-formats-tier1`, the final smoothing pass writes directly to the `r16float` texture, following [Kyle McDonald’s approach](https://github.com/kylemcdonald/Intertidal/tree/fast-ultra). Other devices use the same smoothing pass and copy the packed result from a buffer.
4. **Rock** (`terrain.wgsl`): a signed distance field baked to a 3D texture at start-up, with fine detail added where rays land. Baking removes anything without support and then measures true distances (`clearance.wgsl`), so rays cannot step through walls. The solver reads the same texture. While the camera moves, each frame normally shades one tile in eight and carries the others over from the previous picture. After the camera stops, the renderer corrects depth and refines the picture to 24 samples per pixel. On a busy GPU it can spread each subsequent sample over 16 or 32 frames instead of eight. This gives the water more time per frame while the rock takes longer to settle. The schedule can change only after all tiles have received the same sample.
5. **Shading** (`views/`): refraction, coloured absorption, scattering from bubbles, reflections, wet and dry rock, then foam, droplets, bloom and tone mapping. There are no stored triangles: the Mesh view works out the ones the surfaces would have on the solver's grid.

**Speed** 1× is half the physical rate: the inlet is only a few metres wide, and waves that small look rushed at full rate.

| Simulation setting | Cell size | Liquid particles (limit) | Foam and spray (limit) |
|---|---|---|---|
| Lite | 20 mm | 0.45 M | 0.4 M |
| Low | 16 mm | 0.8 M | 0.7 M |
| Medium | 12 mm | 1.9 M | 1.4 M |
| High | 9.5 mm | 3.7 M | 2.0 M |
| Ultra | 8 mm | 6.0 M | 2.6 M |

In Cove, PIC/APIC reserves space for incoming waves by sizing cells for 0.76 m? of water (0.90 m? on High and Ultra). High uses 12.5 mm cells with the same particle limit and 240 simulation steps per simulated second, allowing 120 distinct frames per second at normal playback speed.

At normal speed, all desktop presets target 120 distinct water frames per second. Between solver steps the renderer projects the liquid, foam and spray along their velocities without feeding those positions back into the simulation. Phones keep their existing update rate. Actual frame rates depend on the display, browser and GPU.

The film uses 6 mm cells and about 11 M particles. The wave schedule is the film's, repeated with small variations. There is no sound.
