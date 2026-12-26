# Intertidal

A 15 s, native-4K shoreline wave animation made with a 3D fluid simulation and a CPU renderer, both written
from scratch in Rust (the only dependency is `rayon`). No GPU, no textures, no video-generation AI.

    bash build.sh            # simulate, render, synthesise sound, mux   -> out/intertidal_4k.mp4

| Step | Command |
|---|---|
| Simulate and cache geometry | `intertidal sim --dx 0.006 --cache cache` |
| Fast preview sim | `intertidal sim --dx 0.012 --cache cache_lo` |
| Stills of every pass | `intertidal render --frames 0,57,147 --pass all --width 1920 --out out/s_%p_%03d.png` |
| Film (Beauty / Clay F150-F254 / Beauty) | `intertidal render --pass film --width 3840 --out out/film.mp4` |

## How it works

* `terrain.rs` – the basalt inlet as one implicit 3D field, shared by solver, renderer and wetness map.
* `sim.rs` – APIC liquid, 346 x 290 x 146 cells at 6 mm, cut-cell rock boundaries, ghost-fluid free surface;
  spray, foam and bubble particles emitted where air gets trapped. 7.5 s of physics plays at half speed.
* `mg.rs` – pressure solve: conjugate gradients with an aggregation-multigrid preconditioner.
* `waves.rs` – incoming surges, imposed only in bands on the open front and right edges.
* `cache.rs` – 3 mm liquid level set plus whitewater and wetness, written once per frame. All passes read it.
* `render.rs` – ray-marched refraction, Beer-Lambert absorption, bubble scattering, wet-rock glints, foam, droplets.
* `tools/audio.py` – sound synthesised from the solver's `frames.csv` telemetry. `tools/sheet.py` – contact sheet.

Art direction lives in a few constants: `SURGES` in `waves.rs`, the outlines and heights in `terrain.rs`,
and `SUN`, `SIG` (water absorption) and `Cam::new` in `render.rs`. Look changes only need a re-render.
The cache is large (tens of GB) and can be deleted once you are done rendering.
