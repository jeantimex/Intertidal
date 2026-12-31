# The lighthouse, and foam in threads

[Simulation guide](README.md) · [Open Lighthouse](https://jeantimex.github.io/Intertidal/?scene=lighthouse) · [Spray, foam and bubbles](whitewater.md)

A block of sea and shore stands on an oak table. Breakers come in from the open side, wrap around the rocks and run up a small beach. The water comes from the same solver as in Inlet and Cove. What differs is the distance: you look at two metres of sea from six metres away. At that distance single bubbles disappear, and foam is a **net of fine white threads**.

![The lighthouse scene: a block of sea with a cliff, a beach and a lighthouse on a wooden table](images/lighthouse.jpg)

**Try it in the demo.** Press **L**, or the bulb at the lower right, to turn off the lights in the room. The lamp of the lighthouse then sweeps over sea, rocks and table. Add `&light=off` to the address to start in the dark.

![The same scene at night. The beam of the lighthouse glitters on the waves.](images/lighthouse-night.jpg)

## Get the thread look

![Threads of foam around the rocks](images/lighthouse-foam.jpg)

The look takes one switch in the code and a few settings. The sliders alone are not enough: they change how much foam there is and how it looks, but not the rule by which it gathers.

**1. Let foam gather in threads.** Set `hasThreads` for a scene in [`scene.ts`](../web/src/scene.ts). It works in any scene, so you can try it in Inlet too.

```ts
lighthouse: {
  // …
  hasThreads: true,
```

| `hasThreads: true` | Without it |
|---|---|
| ![Foam drawn together into thin lines](images/threads-on.jpg) | ![The same moment with loose specks and patches](images/threads-off.jpg) |

**2. Turn off the visible bubbles.** Under **Whitewater → Foam**, set **New bubbles** to 0. Foam then consists of specks only, and threads stay thin. Bubbles that are large enough to see look like beads when the whole sea is only a hand wide.

| New bubbles 0 | New bubbles 2, Bubble size 2 |
|---|---|
| ![Thin threads](images/threads-bubbles-0.jpg) | ![Thick, bumpy bands with single round bubbles beside them](images/threads-bubbles-2.jpg) |

**3. Set the rest.** These are the values of the scene for water and foam. Every other foam setting stays at its default.

| Setting in the panel | Name in `tune` | Value | Why |
|---|---|---|---|
| Foam → New bubbles | `foam.birthRate` | 0 | No single bubbles, see above |
| Foam → Color | `foam.color` | `#dfe6de` | A touch of green. Blue water and a warm sun would otherwise tint white foam violet. |
| Spray → Droplet size | `spray.size` | 1.35 | From this far away, a drop of true size is thinner than a pixel |
| Simulation → Wave size | `motion.waves` | 0.85 | |
| Water → Base color | `water.color` | `#1292f2` | Bright blue over white sand |
| Water → Transparency | `water.transparency` | 1.32 | |
| Water → Reflections | `water.reflections` | 1.2 | |

The scene also calls `useBreakers()`, which sends fewer and taller waves ([`waves.ts`](../web/src/sim/waves.ts)). Each one leaves a white patch, and the pause after it gives the patch time to part into threads.

## What each slider does to the threads

All pictures show the same moment, three simulated seconds after a restart. Compare them with the first picture under step 1.

| Swirl 0 | Swirl 3 |
|---|---|
| ![Long, smooth arcs](images/threads-swirl-0.jpg) | ![Short, curled pieces](images/threads-swirl-3.jpg) |

| Foam size 1.5 | Emission amount 2 | Foam lifetime 2 |
|---|---|---|
| ![Heavier lines](images/threads-size.jpg) | ![More lines, and specks between them](images/threads-amount.jpg) | ![Lines reach further out before they fade](images/threads-lifetime.jpg) |

| You want | Change |
|---|---|
| Long, calm lines | **Swirl** towards 0 |
| Torn, curly lace | **Swirl** from 2 to 3 |
| Finer lines | **Size** from 0.7 to 0.9 |
| Bolder lines | **Size** up to 1.5. Beyond that, loose specks become visible too. |
| A denser net | **Lifetime** or **Emission → Amount**, up to 2 |
| Clear water between the lines | **Lifetime** 0.5 |
| Fainter foam | **Coverage** below 1 |
| Less milky water near the rocks | **Bubbles → Brightness** below 1 |

Some sliders have next to no effect here. **Cohesion** belongs to the rafts of the other scenes, which threads replace. **Bubble size**, **Merge rate**, **Min. foam density** and **Large bubble growth** shape visible bubbles, so they need **New bubbles** above 0.

Double-click the name of a setting to get its default back. To keep your values, write them into `tune` of the scene in `scene.ts`.

## How foam becomes threads

**Count.** Every step, all specks are counted on a flat map with cells of 6 mm. A blur of 13 mm turns the counts into a smooth landscape, high where there is much foam ([`cohere.wgsl`](../web/src/shaders/whitewater/cohere.wgsl)).

**Pull across, never along.** The obvious rule is to pull each speck towards the most foam. It fails: patches shrink to round blobs, and lines break into beads. So a speck may only move *across* the ridges of that landscape, in the direction in which it curves down most. A patch narrows into a line, and a line stays a line. This is the subspace constrained mean shift of Ozertem and Erdogmus (2011), in `thread_pull` in [`diffuse.wgsl`](../web/src/shaders/whitewater/diffuse.wgsl).

**Bend.** Slow eddies push the lines sideways. **Swirl** sets their strength. All specks of one line feel the same eddy, or the line would fray.

**Forget the loose ones.** A lone speck uses up its life four times as fast as one in a dense line. That keeps the water between the lines clear. Foam piled on foam also ages faster, so a white patch opens up within seconds.

These values sit in the code, not in the panel:

| Constant | File | Value | Effect of more |
|---|---|---|---|
| `THREAD_PULL` | `diffuse.wgsl` | 0.001 m²/s | Lines form faster and are thinner |
| `THIN_AGEING` | [`sim.ts`](../web/src/sim/sim.ts) | 4 | Loose specks vanish sooner |
| `RAFT_AGEING` | `sim.ts` | 1 | Lines vanish sooner |
| `PILE_AGEING` | `sim.ts` | 0.45 | White patches open up sooner |
| `SOFT` | [`renderer.ts`](../web/src/render/renderer.ts) | 1.7 | Each speck is drawn wider and softer |

The three ageing values apply to PIC/APIC and the adaptive solver. SPH has values of its own.

**The sea in front.** Particles only fill the back part of the block. In front of it, waves come from a formula, and the same kind of net is painted on them ([`seathreads.wgsl`](../web/src/shaders/whitewater/seathreads.wgsl)). Foam enters the simulation along that very net, so that lines run on across the border.

## Sand that dries

The simulation remembers where water has been. On the beach, that memory darkens the sand. Fresh from a wave it also shines. It dries from the top down, because near the sea water rises from below.

| The wave is still running off | The top of the beach has begun to dry |
|---|---|
| ![Dark, wet sand with foam on it](images/lighthouse-sand-wet.jpg) | ![The upper beach is pale again](images/lighthouse-sand-dry.jpg) |

## Build a scene of your own

A scene is one entry in [`scene.ts`](../web/src/scene.ts): the shader files for its rock and ground, a camera, a few switches and its settings. The solver, the foam and the renderer read that entry and know no scene by name.

| Part of this scene | File |
|---|---|
| Shape of the cliff and the stones | [`diorama/headland.wgsl`](../web/src/shaders/diorama/headland.wgsl) |
| Height of the sand, moss | [`diorama/sandbar.wgsl`](../web/src/shaders/diorama/sandbar.wgsl) |
| Lighthouse, boat, parasols, lamp | [`diorama/stage.wgsl`](../web/src/shaders/diorama/stage.wgsl) |
| Table and room | [`diorama/table.wgsl`](../web/src/shaders/diorama/table.wgsl), [`render/room/`](../web/src/render/room/) |

---

[Spray, foam and bubbles](whitewater.md) | [Contents](README.md) | [Project home](../README.md)
