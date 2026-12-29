# Rendering the water and foam

[Intertidal](../README.md) · [All chapters](README.md) · [Notation](README.md#notation)

## 7. From particles to a surface

At normal speed, desktop playback targets 120 water frames per second. Between solver steps, the renderer projects particle positions forward using their velocities. Those positions affect the displayed water, foam and spray only. The solver continues from the last physical state. See [frame scheduling](../web/src/core/pace.ts) and [density splatting](../web/src/shaders/surface/splat.wgsl).

*[`splat.wgsl`](../web/src/shaders/surface/splat.wgsl), [`resolve.wgsl`](../web/src/shaders/surface/resolve.wgsl), [`water.wgsl`](../web/src/shaders/surface/water.wgsl)*

![From particles to a surface](images/surface.svg)

Once per frame, liquid particles are added into a density grid **twice as fine** as the solver's. With $`d`$ the distance to the particle in units of a fine cell, each adds

```math
W(d) = \frac{1}{9.97}\left(1 - \frac{d^2}{2.5^2}\right)^3 \quad\text{for } d < 2.5
```

This is the *poly6* kernel familiar from SPH. The constant is its integral, $`4\pi\cdot 2.5^3\cdot\tfrac{16}{315}`$. At rest there is one particle per fine cell, so the density inside water is 1.

* **Next to rock** half of the kernel is missing. The density is divided by the share that is not, but by no less than 0.45.
* **Deep inside**, where $`\varphi`$ is above about 0.9, the density is set towards 1, so random gaps do not turn into holes.
* **Two smoothing passes** mix each value with 60 % of the mean of its six neighbours.

The water surface is where the result equals **0.36**. It is found per pixel by marching a ray through the grid and refining the crossing. Only blocks of 8³ cells near water are ever processed, and a coarse grid of their highest and lowest densities lets rays leap through empty space.

**Ripples** of a few millimetres to a few centimetres are too small for the grid. They are added to the surface normal only: many short wave packets with random headings, each moving at the speed of real gravity-capillary waves, $`\omega^2 = gk + (\sigma/\rho)\,k^3`$. They change reflections, not the shape.

**[Caustics in Cove](caustics.md)** are on by default under **Water > Caustics**. Follow a beam of sunlight through three animated diagrams and compare the same wave with focused sunlight switched off and on.

## 8. Drawing the whitewater

Physics decides where foam is. Whether it *looks* like foam is decided here.

**Why is foam white?** Nothing in it is. It is water and air, both clear. What we see is the sky, mirrored in many thousand walls:

![Why foam is white](images/foam-light-anim.svg)

A bubble is air inside something denser. Light that meets its wall at a steep enough angle cannot get in and is reflected completely. So each bubble has a clear, dark middle and a bright ring, and where many are packed together the rings merge into white. The diagram works this out with Fresnel's equations and an index of refraction of 0.8. (For air in plain water it would be 0.75.) The shaders take a shortcut, because light also bounces from bubble to bubble: foam gets a cover that grows with its thickness, and on top of it each bubble is shaded by its shape.

**From afar** *([`foam.wgsl`](../web/src/shaders/whitewater/foam.wgsl))* single bubbles are smaller than a pixel. Each particle adds a soft, wide and faint spot to an image of foam thickness, so neighbours melt into sheets with round edges. A second channel keeps a tiny sharp dome per particle and gives the sheet its grain.

**Close up** *([`domes.wgsl`](../web/src/shaders/whitewater/domes.wgsl), [`domesize.wgsl`](../web/src/shaders/whitewater/domesize.wgsl))* the bubbles themselves are drawn. Most foam particles are a small patch of packed fine bubbles, 0.2 to 0.3 mm in radius, with three slightly wider, clear ones among them. Where the ray meets the water, the shader looks at the nine nearest bubbles of the patch and shows the one that reaches highest there, with the squared height $`\rho^2 - d^2`$ at a distance $`d`$ from its middle. That presses neighbours together along straight walls, as in real foam. They get no outlines, only a brighter side and slightly lighter walls, so from a step away they blur into an even white. A film of foam joins the patches where they lie close together.

The rest are single, larger bubbles: at Medium about one particle in thirty is a bubble of 0.4 to 1.2 mm in radius, and one in a hundred is a big one of 1.2 to 2.4 mm. In both groups the small sizes are the most common. Lower levels have fewer particles and draw a larger share of them as single bubbles, so their number stays about the same. A large bubble is a sphere that sits deep in the water, so only a flat dome looks out. It is clear, with a narrow band of light along its far edge that mirrors the sky, and it wears a collar of fine bubbles.

A large bubble needs rest, as explained in [section 6.5](whitewater.md#65-foam), and company: its radius is also multiplied by $`S(0.25,\,0.70;\,r)`$. Outside a raft it is one more fine patch. Otherwise big clear balls would drift about on open water, which looks wrong at once.

![Cove foam, close up](images/foam-bubbles.jpg)

*A close view of Cove. Larger caps sit in the dense parts of the foam, with fine bubbles along the edges.*

**Colour comes from thickness and light.** Foam itself has next to none. A thin film lets the water through, a thicker one is a cool blue-grey, and only a pile gets close to white. On top of that, slopes that face the sun are lit warmly, while the others only get the dim, bluish light of the sky. Without these differences foam looks like paint.

![A bubble resting in the water](images/bubble-dome.svg)

Drawing whole spheres on top of the water is a common mistake: it looks like scattered pearls. A bubble at the surface is mostly under it.

**Bubbles under water** are not drawn one by one, except that those just below the surface still add to the foam image, fading out within a few centimetres. Their number per volume goes into a 3D texture. The ray through the water collects light scattered by them on top of the absorption of the water, and the result is the milky teal below a breaking wave.

**Droplets** *([`drops.wgsl`](../web/src/shaders/whitewater/drops.wgsl))* are stretched along their motion as in a short camera exposure. A drop thinner than a pixel is drawn one pixel wide and fainter, so it does not flicker. Fine spray *([`mist.wgsl`](../web/src/shaders/whitewater/mist.wgsl))* is drawn as faint streaks about a pixel wide, brighter when the droplets are between the camera and the sun.

| Close-up: finished picture | The same place as particles |
|---|---|
| ![Foam](images/foam-close.jpg) | ![Particles](images/foam-close-particles.jpg) |

On the left, sheets of packed fine bubbles after a crash, and thin foam breaking into small clusters. On the right, mint foam gathers in the same bands, while blue bubbles below it follow eddies you cannot see from above.

With *Wave size* turned down, the crash is gone and some old foam is left: a net of threads and small islands that drifts, tears and closes again. Here it is at 0.1. At 0 the water is almost clear.

![A calm sea](images/calm-sea.jpg)

---

[Previous · Spray, foam and bubbles](whitewater.md) | [Contents](README.md) | [Next · Smoothed particle hydrodynamics](sph.md)
