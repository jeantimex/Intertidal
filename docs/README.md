# Intertidal documentation

[Project home](../README.md) · [Open Inlet](https://jeantimex.github.io/Intertidal/) · [Open Cove](https://jeantimex.github.io/Intertidal/?scene=cove) · [Open Lighthouse](https://jeantimex.github.io/Intertidal/?scene=lighthouse)

Start with the [controls and development guide](../web/README.md) to run the demo, change the solver or capture frames. The chapters below follow a wave from the solver to the screen. Each chapter links to the relevant TypeScript and WGSL files.

## Chapters

- **[The simulation and its five views](overview.md)**
  - [1. The idea in one minute](overview.md#1-the-idea-in-one-minute)
  - [2. What each view shows](overview.md#2-what-each-view-shows)
- **[Liquid on a grid](pic-apic.md)**
  - [3. The equations](pic-apic.md#3-the-equations)
  - [4. Liquid solver: PIC and APIC](pic-apic.md#4-liquid-solver-pic-and-apic)
- **[Incoming waves](waves.md)**
  - [5. Making waves](waves.md#5-making-waves)
- **[Spray, foam and bubbles](whitewater.md)**
  - [6. Whitewater: spray, foam and bubbles](whitewater.md#6-whitewater-spray-foam-and-bubbles)
  - [Lighthouse · Foam in threads, and how to tune it](lighthouse.md)
- **[Rendering the water and foam](rendering.md)**
  - [7. From particles to a surface](rendering.md#7-from-particles-to-a-surface)
  - [8. Drawing the whitewater](rendering.md#8-drawing-the-whitewater)
  - [Caustics in Cove · Animated guide](caustics.md)
- **[Smoothed particle hydrodynamics](sph.md)**
  - [9. A second solver: SPH](sph.md#9-a-second-solver-sph)
- **[Parameters, limits and source map](implementation.md)**
  - [10. Numbers](implementation.md#10-numbers)
  - [11. What is simplified](implementation.md#11-what-is-simplified)
  - [12. Where to find it in the code](implementation.md#12-where-to-find-it-in-the-code)
- **[Further reading](reading.md)**
  - [13. References](reading.md#13-references)

## Notation

**Notation.** $`h`$ is the cell size, $`\Delta t`$ the time step, $`\mathbf{x}_p, \mathbf{v}_p`$ the position and velocity of particle $`p`$, $`\varphi`$ the fill fraction of a cell (0 is air, 1 is water), and $`\xi`$ a fresh random number, uniform in $`[0,1)`$. $`S(a,b;x)`$ is the smoothstep ramp from 0 at $`a`$ to 1 at $`b`$:

```math
S(a,b;x) = t^2(3-2t), \qquad t = \min\!\left(\max\!\left(\frac{x-a}{b-a},\,0\right),1\right)
```

Units are metres, seconds and radians unless stated otherwise.
