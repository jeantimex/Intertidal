# The simulation and its five views

[Intertidal](../README.md) · [All chapters](README.md) · [Notation](README.md#notation)

## 1. The idea in one minute

There are two simulations, one feeding the other.

* **The liquid.** At High, about three million particles carry the water. In each step they hand their velocity to a grid, the grid makes the flow incompressible, and the particles take the corrected velocity back and move. (That is PIC/APIC. The default is its [adaptive variant](pic-apic.md#49-adaptive-fewer-particles-in-the-deep), which gets by with about half the particles. With SPH, particles push each other directly.)
* **The whitewater.** Up to two million much smaller particles stand for trapped air. They are born where the liquid tumbles or collides, and are then carried by it. They do not push back on the liquid.

Then the picture: the liquid particles are turned into a smooth surface, and the whitewater is drawn on, in and above it.

![One time step, and one frame](images/pipeline.svg)

The box in the middle matters. Whitewater and rendering never look inside the liquid solver. They only read that shared state, so [a second solver, SPH, can take its place](sph.md#9-a-second-solver-sph).

Here are both at work on the same block of water:

![The same dam break with both solvers, animated](images/solvers-3d.svg)

*This diagram isolates the two solvers by omitting rock, waves and whitewater. The grid example treats each cell as either water or air and solves pressure exactly. The demo uses [a sub-cell surface and iterative pressure sweeps](pic-apic.md#46-pressure).*

## 2. What each view shows

These five views show the same Inlet wave, paused 3.55 simulated seconds after initialization on Medium with PIC/APIC. The app can switch between them at any time, or compare two with a divider.

### Beauty

![Beauty view](images/view-beauty.jpg)

The finished picture. Look for:

* **White, grey and clear foam.** Only piled-up foam is white. A thin film takes the colour of the water below it.
* **Milky teal water** next to the breaking wave. Those are bubbles still under the surface, scattering light.
* **Dark, sharp-edged gaps** in the foam, where the flow has torn it open.

### Clay

![Clay view](images/view-clay.jpg)

One grey material, no colour, no transparency. This is the view for judging **shape**. The water is the smooth part. The brighter, granular part is foam, which has a small height of its own so that light catches its edges. Bumps in the smooth part would be flaws in the surface reconstruction of [section 7](rendering.md#7-from-particles-to-a-surface).

### Particles

![Particles view](images/view-particles.jpg)

The whitewater with nothing hidden by shading. The colour is the particle's current kind:

| Colour | Kind | Where to look |
|---|---|---|
| Mint to white | **Foam** at the surface. Brighter where many overlap | Along the crests and in the curved streaks they leave behind |
| Blue | **Bubbles** below the surface | Under the breaking wave, drawn into thin threads by small eddies |
| Orange to yellow | **Droplets** in the air. Yellow is faster | In front of the rock faces that were just hit |
| Dark blue area | The liquid surface | The liquid particles below it are not drawn, or they would hide everything else |

Streaks show the flow: foam collects where surface currents meet and leaves the places where water wells up.

### Mesh

![Mesh view](images/view-mesh.jpg)

The water and the rock as triangles, **one solver cell per square**, each split by a diagonal. This shows the resolution honestly. Anything smaller than a couple of squares, such as fine ripples and single foam bubbles, cannot come from the liquid solver and is added by other means. The renderer has no triangles: this view works out, per pixel, the ones a marching-tetrahedra mesh would have.

### Wetness

![Wetness view](images/view-wetness.jpg)

Orange is rock that water has touched recently, dark is dry rock. Water runs from pale green where it is a thin sheet to dark blue where it is deep. A cell of rock dries with a time constant of 9 s.

### Cove

[Open Cove](https://jeantimex.github.io/Intertidal/?scene=cove) for a closer look at bubbles. Pause with Space and press **2** to compare the water and foam against the gray Clay material.

| Beauty | Clay |
|---|---|
| ![Cove water](images/cove.jpg) | ![The same wave in Clay](images/cove-clay.jpg) |

![Close-up of the reconstructed surface in Mesh view](images/mesh-close.jpg)

---

[Contents](README.md) | [Next · Liquid on a grid](pic-apic.md)
