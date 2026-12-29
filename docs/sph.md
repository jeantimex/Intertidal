# Smoothed particle hydrodynamics

[Intertidal](../README.md) · [All chapters](README.md) · [Notation](README.md#notation)

## 9. A second solver: SPH

*[`shaders/sph/`](../web/src/shaders/sph/), chosen with* Solver *in the panel or with `?solver=sph`*

![A wave breaking in the inlet, simulated with SPH](images/sph-beauty.jpg)

*Inlet with SPH on Medium, 3.1 simulated seconds after initialization.*

> **Solver 2 of 2.** Everything in this section is specific to SPH, and takes the place of [section 4](pic-apic.md#4-liquid-solver-pic-and-apic). Waves, whitewater, surface and views use the same code for both. Wave height and the ageing of foam are set a little differently ([9.7](#97-handing-over-to-the-rest), [9.9](#99-compared)).

### 9.1 The idea: no grid, only neighbours

*Smoothed particle hydrodynamics* (SPH) also carries the water on particles. The difference is where pressure comes from.

![Two ways to find the pressure](images/sph-idea.svg)

SPH reads any quantity $`A`$ of the fluid as a weighted mean over the particles nearby:

```math
A(\mathbf{x}) = \sum_j V_j\,A_j\,W(|\mathbf{x} - \mathbf{x}_j|)
```

$`V_j`$ is the volume a particle stands for, and the *kernel* $`W`$ is a smooth bump that falls to zero at the distance $`R`$. Every term of the equations in [section 3](pic-apic.md#3-the-equations) becomes a sum over neighbours:

| | PIC / APIC | SPH |
|---|---|---|
| Advection | particles move | particles move |
| Pressure | one equation system for the whole grid | each particle, from its own density |
| Incompressible | yes, up to the error of the solver | nearly: water is a stiff spring |
| A push travels | through all the water in one step | from neighbour to neighbour, a short way per substep |
| Costs time | sweeps of the pressure solver | finding and reading neighbours, several times per step |

Particles start half a cell apart, as with the grid solver, and feel each other within $`R = 0.8575\,h`$, which is 1.715 times their spacing. In still water that is about 20 neighbours.

One particle and its surroundings, in water that starts out far too dense:

![One step of SPH, animated](images/sph-3d.svg)

*Densities, pushes and motion are computed with the formulas below. The crowding is exaggerated, and the last part shows many substeps, slowed by extra damping so that the particles settle.*

### 9.2 Density, twice

*[`sphdensity.wgsl`](../web/src/shaders/sph/sphdensity.wgsl), [`sphkernel.wgsl`](../web/src/shaders/sph/sphkernel.wgsl)*

With $`q = |\mathbf{x}_i - \mathbf{x}_j| / R`$ and the volume $`V_0 = (h/2)^3`$ of a particle at rest, each particle has two densities, both relative to water at rest:

```math
\rho_i = \frac{V_0}{1.06}\sum_j \frac{15}{2\pi R^3}(1-q)^2, \qquad \rho^\text{near}_i = V_0\sum_j \frac{15}{\pi R^3}(1-q)^3
```

The sums include the particle itself. (1.06 corrects for adding up a few points instead of integrating.) This is the *double density* of Clavet et al. (2005).

![What one neighbour adds, and the pressure that follows](images/sph-density.svg)

**Why two?** The first density only says how crowded a place is. Two particles on the same spot and two at a small distance count almost the same, so nothing would keep particles from clustering in pairs. The near density is steeper. It hardly notices the usual spacing, but rises quickly when two particles almost touch, and pushing against it keeps them evenly spread.

### 9.3 Pressure and viscosity

*[`sphpressure.wgsl`](../web/src/shaders/sph/sphpressure.wgsl)*

Each density gives a pressure, here divided by the density of water:

```math
p_i = c^2 (\rho_i - 1), \qquad p^\text{near}_i = 0.0075\,c^2 \rho^\text{near}_i
```

Where $`\rho_i < 1`$ the pressure is negative and pulls. Only 5 % of that is kept: enough for a little cohesion, not enough to tear a splash into clumps. Two neighbours push with the mean of their pressures, along the line between them:

```math
\mathbf{a}_i = \frac{1}{\rho_i}\sum_j V_0 \left[ \frac{p_i + p_j}{2\rho_j}\,\bigl|\nabla W_{ij}\bigr| + \frac{p^\text{near}_i + p^\text{near}_j}{2\rho^\text{near}_j}\,\bigl|\nabla W^\text{near}_{ij}\bigr| \right] \frac{\mathbf{x}_i - \mathbf{x}_j}{|\mathbf{x}_i - \mathbf{x}_j|}
```

**How stiff is the water?** $`c`$ is the speed of sound, the *Stiffness* slider, 5 m/s by default. Real water has about 1480 m/s. The choice is a trade:

* **Soft water sags.** To carry the water above it, a particle at depth $`d`$ has to be compressed until its pressure is $`g\,d`$. That needs $`\rho - 1 = g\,d/c^2`$, which is 12 % under 30 cm of water. Measured in deep water, the median is 13 %. Doubling $`c`$ would make it a quarter of that.
* **Stiff water needs short substeps.** A push only reaches the next neighbours, so in one substep $`\delta t`$ sound must not outrun them. Here $`c\,\delta t \le 0.6\,h`$, or the water explodes. Twice the $`c`$ means twice the substeps.

**Looking ahead.** Densities and pressures are not taken where the particles are, but where they will be after 1.5 substeps, $`\mathbf{x}^* = \mathbf{x} + 1.5\,\delta t\,\mathbf{v}`$. Two particles that approach each other then start to push before they meet. That damps the vibration that a stiff spring otherwise has.

**Viscosity** lets neighbours take on a share of each other's velocity:

```math
\Delta\mathbf{v}_i = \min(\nu\,\delta t,\,0.5)\,\sum_j V_0\,\frac{315}{64\pi R^3}\,(1-q^2)^3\,(\mathbf{v}_j - \mathbf{v}_i)
```

$`\nu`$ is the *Viscosity* slider, 3 per second by default. It is there to calm noise between particles; it is far more than water has.

**Safety limits.** No push changes a velocity by more than 1 m/s per substep, which only matters for particles that were added on top of each other. Particles with fewer than 8 neighbours are slowed a little by the air. Speed is limited to 6 m/s, as with the grid.

### 9.4 Rock

*[`sphwalls.wgsl`](../web/src/shaders/sph/sphwalls.wgsl)*

Rock holds no particles, so next to it the sums come out too low. A common cure is to fill walls with fixed particles. Here the missing part is worked out instead: it is the integral of the weight over everything behind a flat wall at distance $`d = qR`$, and the signed distance field of the rock supplies $`d`$.

![The part that is missing at a wall](images/sph-wall.svg)

```math
\rho_\text{wall}(q) = 15\left(\tfrac{1}{30} - \tfrac{q}{12} + \tfrac{q^3}{6} - \tfrac{q^4}{6} + \tfrac{q^5}{20}\right)
```

```math
\rho^\text{near}_\text{wall}(q) = 30\left(\tfrac{1}{60} - \tfrac{q}{20} + \tfrac{q^3}{6} - \tfrac{q^4}{4} + \tfrac{3q^5}{20} - \tfrac{q^6}{30}\right)
```

Both are $`\tfrac12`$ right at the wall, because half of the sphere lies behind it, and 0 at $`q = 1`$. Their slopes give the push away from the wall, as if water of the same pressure stood behind it. The wall never pulls. A particle that still comes closer than $`0.12\,h`$ is moved out along the normal and loses the part of its velocity that points into the rock, as in [section 4.7](pic-apic.md#47-grid-to-particles-and-moving). The sides of the box work the same way.

Treating the rock as flat is fair, because $`R`$ is only about 1 cm. In sharp corners the share of the wall is an estimate.

### 9.5 Finding neighbours on a GPU

*[`sphsort.wgsl`](../web/src/shaders/sph/sphsort.wgsl), [`sphforces.wgsl`](../web/src/shaders/sph/sphforces.wgsl)*

This is where the time goes. In every substep, up to millions of particles each need to know who is near. Comparing all pairs is out of the question, so particles are sorted by grid cell. As $`R`$ is smaller than a cell, all neighbours are in the 3 × 3 × 3 cells around a particle.

![Finding the neighbours](images/sph-neighbours.svg)

The sort is a **counting sort**: count the particles per cell, turn the counts into starting places, and copy each particle to its place. The middle step is a running total over millions of cells, where each number depends on all before it. It is split into two levels, so that a GPU can work on it in parallel:

```text
count        particles per cell                                   parallel
group sums   add up each group of 256 cells                       parallel
block sums   running total of the groups in blocks of 256 groups  parallel
scan         running total of the blocks, about a hundred at most  one thread
spread       every cell learns where its particles start          parallel
place        copy particles to their places                       parallel
```

Three details make the search fast:

* **Cells of one column follow each other in memory.** The 27 cells are then at most nine stretches, and each is read from start to end.
* **Cells out of reach are skipped** before any particle is read. Only one in ten particles of the 27 cells is a neighbour.
* **Particles sit in memory next to their neighbours**, so reading them makes good use of the cache.
* **The search is done once.** The density pass notes in a few bits per particle which candidates were close enough, and the pressure pass reads only those.

### 9.6 One step

![One time step of the SPH solver](images/sph-step.svg)

The number of substeps follows from the limit on sound, $`\lceil c\,\Delta t / (0.6\,h) \rceil`$. With the default stiffness that is 5 at Low, 6 at Medium, 8 at High and 9 at Ultra. SPH uses steps of 1/120 s on High and Ultra too, twice as long as the grid solver, because the substeps keep it stable anyway.

```text
repeat ⌈ c · Δt / (0.6 h) ⌉ times:
    forces      gravity, wave band and pointer change v;  look ahead:  x* = x + 1.5 δt · v
    sort        counting sort by the cell of x*
    density     ρ and ρ_near from the neighbours, plus the wall
    pressure    v ← v + δt · (a + viscosity);  x ← x + δt · v;  keep out of rock
to the grid     mass, momentum and count per cell;  velocity = momentum / mass
gradient        each particle reads ∇v from the grid
again           to the grid with the gradient, as in APIC;  fill fraction;  read ∇v once more
open sea        remove surplus particles, top up missing ones
```

### 9.7 Handing over to the rest

![One contract, two solvers](images/solver-interface.svg)

Everything after the solver reads only these buffers:

| Buffer | Meaning | PIC / APIC | SPH |
|---|---|---|---|
| `particles` | position, identity | moved in G2P | moved in `sphpressure.wgsl` |
| `motions` | velocity $`\mathbf{v}`$ and gradient $`\mathbf{C}`$ | from the grid | $`\mathbf{v}`$ directly, the gradient from the grid |
| `cellCounts` | particles per cell | counted in P2G | the same shader |
| `fillLevels` | fill fraction $`\varphi`$ | smoothed count | the same shader |
| `gridVelocity` | face velocities with validity marks | after projection | momentum / mass, no pressure solve |

The gradient could be summed over neighbours. It is read from the grid so that it has the same smoothing as with PIC/APIC. The rules of [section 6.2](whitewater.md#62-birth-where-is-air-trapped) then work unchanged, apart from the factor of 1.4 mentioned there. The first transfer has no gradient to work with and blurs the flow, so it is repeated with the one it found. Without that, crests trap too little air.

Foam needs a few adjustments. Water moved by SPH comes to rest between waves, and nothing tears the foam apart, so with the rules for PIC/APIC it piles up into white sheets:

- the lifetime of foam is halved (`FOAM_LIFE` in `sim.ts`),
- rafts age as fast as loose foam, instead of half as fast (`RAFT_AGEING` in `diffuse.wgsl`),
- next to steep rock every speck keeps its own distance of up to 1.5 cells, or they would line up along the water's edge (`WALL_ROOM`).

### 9.8 What it looks like

These views come from the same run on Medium. Half a second before the picture at the top of this section, two streams meet between the rocks and throw up foam and spray:

![Two streams colliding](images/sph-crash.jpg)

Half a second later the foam has gathered along the crest. Close up, it is a patchwork: dense where currents push it together, loose bubbles in between, and clear water in the gaps.

![Close-up of the foam](images/sph-close.jpg)

The moment of the picture at the top, in the other views ([section 2](overview.md#2-what-each-view-shows) explains them):

| Particles | Clay | Mesh |
|---|---|---|
| ![Particles view](images/sph-particles.jpg) | ![Clay view](images/sph-clay.jpg) | ![Mesh view](images/sph-mesh.jpg) |

In the particles view, foam (mint to white) lines up along the crests, bubbles (blue) fill the water that has just broken, and droplets (orange) still fall from the rock. Mesh shows the surface beneath the foam.

### 9.9 Compared

Both runs use Medium with the same wave schedule. Times include warmup.

| | PIC / APIC | SPH |
|---|---|---|
| 6 s, a wave has just broken | ![PIC/APIC after a wave](images/compare-apic-6s.jpg) | ![SPH after a wave](images/compare-sph-6s.jpg) |
| 9 s, the lull that follows | ![PIC/APIC in the lull](images/compare-apic-9s.jpg) | ![SPH in the lull](images/compare-sph-9s.jpg) |

![Both solvers over twelve seconds, measured](images/sph-compare.svg)

While waves arrive, both move the water at a similar speed. Then they part. PIC/APIC keeps moving at about 0.3 m/s and keeps making foam, which currents stretch into streaks and lace. SPH comes to rest, and its foam arrives in bursts and is gone again a few seconds later. Its water is then clearer and darker, because few bubbles are left in it.

Earlier measurements on an RTX 5090 give a sense of the relative costs. Performance depends on the GPU, driver and scene.

| Medium, RTX 5090 | PIC / APIC | SPH |
|---|---|---|
| GPU time per step, whitewater included | 1.4 ms | 6.4 ms |
| Mean speed while waves arrive (1 to 5 s) / in the lull (7 to 11 s) | 0.52 / 0.33 m/s | 0.47 / 0.15 m/s |
| Foam particles at 6 s / 10 s | 424 000 / 135 000 | 332 000 / 17 000 |
| Bubbles at 6 s / 10 s | 275 000 / 155 000 | 270 000 / 3 000 |
| Compression in deep water | none by design | 13 % (median) |
| Particles per cell well below the surface | 8 to 13, scatter ± 5 and more | 8 to 9, scatter ± 1.4 |
| Mean sea level over 8 s, 0.34 m wanted (Low) | 0.323 m | 0.358 m |

Speeds leave out the band where waves are imposed. Part of the difference in foam is a choice: it lives shorter with SPH ([section 9.7](#97-handing-over-to-the-rest)), and SPH is given 28 % higher waves, so that the first surge moves as much water as with the grid.

**Which one to use?** The default is the adaptive variant of PIC/APIC, which looks much the same and is faster still. PIC/APIC itself is about five times as fast as SPH, does not compress, and its restless water makes the richer foam. SPH spreads its particles more evenly and calms down between waves. On the card above, Medium runs at full speed, while High reaches about 80 % of it and Ultra about 40 %. The page then shows slow motion instead of falling behind.

---

[Previous · Rendering the water and foam](rendering.md) | [Contents](README.md) | [Next · Parameters, limits and source map](implementation.md)
