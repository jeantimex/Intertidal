# Parameters, limits and source map

[Intertidal](../README.md) · [All chapters](README.md) · [Notation](README.md#notation)

## 10. Numbers

| Quality | Cell size | Grid | Time step | Pressure sweeps | Liquid particles, at most | Whitewater, at most |
|---|---|---|---|---|---|---|
| Lite | 20 mm | 104 × 87 × 44 | 1/60 s | 18 | 0.45 M | 0.4 M |
| Low | 16 mm | 130 × 109 × 55 | 1/120 s | 22 | 0.8 M | 0.7 M |
| Medium | 12 mm | 173 × 145 × 73 | 1/120 s | 28 | 1.9 M | 1.4 M |
| High | 9.5 mm | 219 × 184 × 93 | 1/240 s | 36 | 3.7 M | 2.0 M |
| Ultra | 8 mm | 260 × 218 × 110 | 1/240 s | 44 | 6.0 M | 2.6 M |

The table lists the base grid settings. Cove sizes PIC/APIC cells for 0.76 m³ of water on Lite through Medium and 0.90 m³ on High and Ultra, leaving room for incoming waves. SPH limits the outer step rate to 120 Hz and uses smaller internal steps.

The box measures 2.076 × 1.74 × 0.876 m. Playback at speed 1× runs at half the physical rate, because waves this small look hurried at full speed. All times in this document are simulated time.

**Slow computers and phones.** The adaptive solver starts on Lite on phones and Medium elsewhere. While it runs, [`pace.ts`](../web/src/core/pace.ts) watches the frame rate. If the chip cannot keep up, it first shrinks the picture, then accepts 30 pictures per second, and only then slows the water down. If the simulation alone is too much, a blurred picture would not help, so it stays sharp. Lite with the adaptive solver (`?detail=lite`) asks the least of a graphics chip. All this was tested with artificial load, not yet on many real devices.

Previously measured in Inlet with PIC/APIC at High and otherwise default settings, at three moments after a restart:

| | 3 s | 5.5 s | 8.5 s |
|---|---|---|---|
| Liquid particles | 2.75 M | 2.94 M | 3.07 M |
| Cells in the pressure solve | 310 000 | 328 000 | 327 000 |
| Pressure residual (RMS, share of right-hand side) | 3.9 % | 3.8 % | 4.5 % |
| Large drops of spray, without fine spray and liquid droplets | 5 900 | 5 600 | 300 |
| Foam | 219 000 | 349 000 | 235 000 |
| Bubbles | 134 000 | 277 000 | 119 000 |

After 12.6 s, full cells in the inlet held 8 particles in the median, and 90 % of them between 4 and 15.

## 11. What is simplified

This is a simulation made to look right in real time, not an engineering tool. Known shortcuts:

* **Water ignores whitewater.** Foam and bubbles do not slow the water, make it lighter or displace it.
* **No surface tension and no viscosity** in the liquid with PIC/APIC. Thin sheets break up at the scale of the grid and not where physics would break them. The remaining damping is numerical.
* **No air.** It has no pressure, and only fine spray feels a light breeze. A pocket enclosed by water collapses instead of cushioning.
* **SPH water is compressible**, by 12 % under 30 cm of water, and thicker than real water. Newer methods such as IISPH and DFSPH ([references](reading.md#13-references)) solve for a pressure that keeps the density constant. They allow longer steps, but need several rounds over all neighbours per step.
* **The pressure solve of PIC/APIC stops early**, after a fixed number of sweeps, and the drift correction adds small divergence on purpose. Volume is held in balance, not conserved exactly. Particles are also added and removed in the wave band.
* **Large steps.** At the 6 m/s limit a particle crosses about 2.6 cells per step at High. Most water moves far slower.
* **Trapped particles.** Some liquid particles collect in crevices of the rock and in corners. After 12.6 s, about 12 % of all particles sat in some 640 cells that held more than 100 each. It does not show, but it wastes memory.
* **Whitewater constants are tuned by eye** against footage of real waves. The structure of the model has physical reasons. Its numbers are not measurements.
* **Foam lives on a height map** for cohesion. Under an overhanging crest, foam above and below is counted together.
* **Fine ripples** are a shading effect.

## 12. Where to find it in the code

| Step | File |
|---|---|
| The scenes and what makes them different | [`scene.ts`](../web/src/scene.ts) |
| Order of all passes | [`sim/sim.ts`](../web/src/sim/sim.ts) |
| Shared parameters, noise, particle layouts, grid lookup | [`shared/common.wgsl`](../web/src/shaders/shared/common.wgsl), [`shared/records.wgsl`](../web/src/shaders/shared/records.wgsl), [`shared/grid.wgsl`](../web/src/shaders/shared/grid.wgsl) |
| Particles to grid | [`solver/p2g.wgsl`](../web/src/shaders/solver/p2g.wgsl) |
| Pressure system, solve, projection | [`solver/matrix.wgsl`](../web/src/shaders/solver/matrix.wgsl), [`solver/freesurface.wgsl`](../web/src/shaders/solver/freesurface.wgsl), [`solver/sor.wgsl`](../web/src/shaders/solver/sor.wgsl), [`solver/project.wgsl`](../web/src/shaders/solver/project.wgsl) |
| Grid to particles | [`solver/g2p.wgsl`](../web/src/shaders/solver/g2p.wgsl), [`solver/gather.wgsl`](../web/src/shaders/solver/gather.wgsl) |
| Adaptive solver | [`solver/deep.wgsl`](../web/src/shaders/solver/deep.wgsl), [`solver/merge.wgsl`](../web/src/shaders/solver/merge.wgsl), [`solver/split.wgsl`](../web/src/shaders/solver/split.wgsl), [`solver/coarsen.wgsl`](../web/src/shaders/solver/coarsen.wgsl), [`solver/refine.wgsl`](../web/src/shaders/solver/refine.wgsl) |
| SPH solver | [`sph/`](../web/src/shaders/sph/) |
| Rock openings | [`solver/solidface.wgsl`](../web/src/shaders/solver/solidface.wgsl) |
| Waves | [`shared/waves.wgsl`](../web/src/shaders/shared/waves.wgsl), [`sim/waves.ts`](../web/src/sim/waves.ts) |
| Whitewater: birth | [`whitewater/emit.wgsl`](../web/src/shaders/whitewater/emit.wgsl) |
| Whitewater: motion and death | [`whitewater/diffuse.wgsl`](../web/src/shaders/whitewater/diffuse.wgsl) |
| Whitewater: rafts and cohesion | [`whitewater/scatter.wgsl`](../web/src/shaders/whitewater/scatter.wgsl), [`whitewater/raft.wgsl`](../web/src/shaders/whitewater/raft.wgsl), [`whitewater/cohere.wgsl`](../web/src/shaders/whitewater/cohere.wgsl) |
| Surface | [`surface/`](../web/src/shaders/surface/) |
| Views | [`views/`](../web/src/shaders/views/) |
| Keeping up on slow chips | [`core/pace.ts`](../web/src/core/pace.ts) |
| Every default value | [`settings.ts`](../web/src/settings.ts) |

---

[Previous · Smoothed particle hydrodynamics](sph.md) | [Contents](README.md) | [Next · Further reading](reading.md)
