# Intertidal web app

[Live demo](https://jeantimex.github.io/Intertidal/) · [Project home](../README.md) · [Simulation guide](../docs/README.md)

The browser app uses TypeScript, WebGPU and WGSL. [lil-gui](https://lil-gui.georgealways.com) provides the control panel.

## Development

Use Node.js 24 with npm and a WebGPU-enabled browser. Run these commands from `web/`.

```sh
npm ci
npm run dev
```

Vite prints a local URL. For a production preview, run `npm run build` followed by `npm run preview`. The [Pages workflow](../.github/workflows/deploy.yml) builds and publishes `web/dist/` when a push to `main` changes the web app or workflow.

## Controls

| Input | Action |
|---|---|
| Drag, scroll or pinch | Orbit or zoom |
| Right-drag or Shift-drag | Stir the water |
| 1 through 5 | Beauty, Clay, Particles, Wetness and Mesh |
| Drag the divider | Compare a view with Beauty. Double-click to centre it. |
| Space / R / C | Pause or resume / restart / reset the camera |
| L | Lights on or off, in Lighthouse |
| S / H | Toggle settings / hide or show the interface |

Choose **Inlet**, **Cove** or **Lighthouse** at the bottom of the screen. Changing scenes reloads the page and keeps the solver, detail and resolution. The settings panel is about the water. Double-click a setting label to restore its default.

Links can open a particular configuration. Try [Cove in Clay](https://jeantimex.github.io/Intertidal/?scene=cove&view=clay) [Inlet with SPH](https://jeantimex.github.io/Intertidal/?solver=sph&detail=medium) or [Lighthouse at night](https://jeantimex.github.io/Intertidal/?scene=lighthouse&light=off). The solver values are `adaptive`, `apic` and `sph`. Use `resolution=100` for native rendering.

## Loading and frame rate

Inlet warms up for 1.6 simulated seconds. The whitewater kernels run during warmup so the first wave can leave foam. Cove opens later in the surge. On a slow first visit, the loading preview lets you move the camera while the remaining shaders compile.

The default solver is adaptive PIC/APIC. Phones start on Lite and other devices on Medium. To see the phone settings on a computer, add `device=phone`. Auto resolution lowers the render size under load. See [grid sizes and particle budgets](../docs/implementation.md#10-numbers).

At 1× playback, one real second advances half a simulated second. Desktop playback targets up to 120 distinct water frames per second. Between solver steps the renderer estimates particle positions from velocity. Phones draw at the solver cadence when the view is still, with at most two pictures in flight.

Add `?stats=1` and open settings to see submitted FPS, water updates, callback gaps and GPU queue completion time. On supported devices the panel also reports GPU timings for simulation, surface reconstruction, shading and rock refinement. Submitted frames can differ from frames presented by the display.

## Verification

Browser checks use headless Chrome with WebGPU. Run the commands below from this directory.

| Command | Coverage |
|---|---|
| `npm run check` | Rock geometry, water level, views, pause and GPU errors |
| `npm run check -- --preview` | Loading preview and camera handoff |
| `npm run check -- --tiles` / `--packed` | Rock refinement schedules or the surface buffer fallback |
| `npm run check:inlet` | Foam and bubbles at startup and the first breaking wave |
| `npm run check:cove` | Beauty and Clay coverage, bubble relief and movement |
| `npm run check:cove -- --apic --high` | High-detail PIC/APIC timing and water level |
| `npm run check:cove -- --close` | Repeatable close-up of bubble walls |
| `npm run pace` | Frame scheduling under simulated device loads |
| `npm run visual` / `npm run bench` | Compare pictures or GPU timings against the Git revision in `test/baseline.json` |
| `npm run lint` / `npm run format:check` | Static analysis and formatting |

Inlet and Cove screenshots go to `node_modules/.visual/`. Use `npm run check:cove -- --refresh` to refresh the saved particle state after a simulation layout change. After an intentional rock change, `npm run check -- --update` refreshes the rock test data.
