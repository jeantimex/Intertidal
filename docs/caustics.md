# Caustics in Cove

[Simulation guide](README.md) · [Open Cove](https://jeantimex.github.io/Intertidal/?scene=cove) · [Rendering the water](rendering.md)

Watch a single pebble as a wave passes overhead. A thin ribbon of light crosses the stone, splits, and disappears. The stone stays still. The moving water above it changes where sunlight lands. Those concentrations of light are called **caustics**.

![Sunlight gathering into narrow curves across the submerged pebble bed](images/caustics-on.jpg)

**Try it in the demo.** In Cove's Beauty view, tilt the camera down toward the shallows. Press **Space** to pause, then switch **Water → Caustics** off and on. Look near the lower centre of the two images below. The wave, the pebble outlines and the camera are identical.

| Off | On |
|---|---|
| ![The pebble bed with ordinary underwater shading](images/caustics-off.jpg) | ![The same frame with focused sunlight](images/caustics-on.jpg) |

## 1. Find the surface facing the sky

The solver stores liquid in three dimensions. To follow sunlight, Cove first needs a height and a direction at each point on the surface. The [surface sampling shader](../web/src/shaders/surface/lightfield.wgsl) looks down through the [density field](rendering.md#7-from-particles-to-a-surface) and records the first crossing of the water surface.

![A wave curls over itself. Gold dots mark the first hit in each column and cyan lines show the surface normals.](images/caustic-surface.svg)

Each gold dot represents one sample. Its **normal** is the short cyan line perpendicular to the surface. The animation highlights the columns in sequence so you can follow one row. The GPU processes them in parallel.

The result is a **192 × 160** texture. RGB stores the normal and alpha stores height in metres. The light pass reuses that texture across a denser grid of rays. A curling crest can hide a second surface below it, so this approximation misses light passing through several layers of water.

## 2. Bend the rays

Follow two adjacent rays in the animation. They enter the water travelling in parallel. Each bends toward the local normal according to Snell's law. Where the normals tilt toward one another, the rays can reach nearly the same point on the bed.

![Parallel rays bend at a moving surface. Bright patches form where several rays reach the bed together.](images/caustic-rays.svg)

The [vertex shader](../web/src/shaders/surface/caustics.wgsl) uses an air-to-water refractive index ratio of **0.75**. The simulated surface gives the broad motion. For finer curvature, the shader adds short waves paired with weaker waves travelling back at a slight angle. Their interference lets a line grow and fade in one place even as a swell moves toward shore. These small waves are a shading approximation. They do not push the liquid or foam.

## 3. Measure how tightly the light gathers

Imagine a patch of water made of two triangles. Hold the incoming light fixed and let refraction squeeze its footprint on the bed. Halving the area doubles the light per square metre. Reducing it to a quarter gives four times the intensity before shading.

![A fixed patch on the left projects onto a narrower patch on the right. Its brightness increases as its area shrinks.](images/caustic-area.svg)

Cove draws a grid of **384 × 320** cells into a **1152 × 960** light map. Each projected triangle carries its original grid coordinates. The fragment shader measures how much of the original patch fits into one pixel using the two screen-space derivatives of those coordinates.

```wgsl
let x = dpdx(b.source);
let y = dpdy(b.source);
let area = abs(x.x * y.y - x.y * y.x);
```

This determinant gives the area ratio even when the triangle shears. A flat surface gives a ratio of one. If the surface folds the projection over itself, several triangles can land on one pixel. Additive blending sums their contributions.

## 4. Put the light on the stones

The [projection code](../web/src/shaders/surface/focus.wgsl) uses a plane **0.222 m above the simulation floor**, near the tops of the pebbles. The camera ray bends through the water and hits the actual rock. The [water shader](../web/src/shaders/views/waterlook.wgsl) projects that hit onto the light map along the average underwater sunlight direction. This keeps the pattern anchored to the scene when the camera moves.

A small depth-dependent offset in the red and blue samples approximates the coloured edges of a bright line. The shader softens the strongest peaks so the [stone's mineral grain](../web/src/shaders/rock/mineral.wgsl) stays visible. Rock shadows weaken the effect. Turning the sun off skips both light passes.

The single projection plane works best on the shallow bed. Steep walls and deep water can show misplaced highlights because the renderer estimates the light path from that plane to the rock. The [renderer](../web/src/render/renderer.ts) keeps the light map at a fixed size even when the canvas grows.

### Related implementation

[webgpu-water](https://github.com/jeantimex/webgpu-water/tree/59d680ce4d39d62758fb10820dc754adedf622c9/src/shaders/water) demonstrates projected caustics over a pool. Its simulation already supplies a two-dimensional water texture. Cove extracts that texture from its three-dimensional liquid each time it draws the effect.

---

[Rendering the water and foam](rendering.md) | [Contents](README.md) | [Project home](../README.md)
