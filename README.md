# Intertidal

Waves breaking into a basalt inlet, simulated and rendered live in the browser with WebGPU. Every drop, bubble and patch of foam in the picture is a particle that is being simulated while you watch. Nothing is played back.

**[Live demo](https://jeantimex.github.io/Intertidal/)** (needs a browser with WebGPU, such as a current Chrome, Edge or Safari)

https://github.com/user-attachments/assets/57ce30dd-eba8-4852-a167-de49933edca9

*One minute of the real-time version, filmed frame by frame on High: the finished picture, then the clay, particles, wetness and mesh views compared with it.*

This document explains how it works, as a tutorial. It starts from the equations, goes through the liquid solvers, PIC/APIC with its faster adaptive variant and SPH, step by step, and then spends most of its time on the part that is hardest to find written down: how **spray, foam and bubbles** are born, move, hold together and die. Formulas and constants are the ones in the shaders, and each section names the file to read.

| Folder | What it is |
|---|---|
| [`web/`](web/) | The real-time version described here: TypeScript and WebGPU. Its [README](web/README.md) covers running it and the controls |
| [`rust/`](rust/) | An offline version of the same scene on the CPU, which renders a 4K film |
| [`docs/`](docs/) | The pictures of this page, and the scripts that draw [the diagrams](docs/figures.py) and the animations of [the solvers](docs/figures3d.py) and [the foam](docs/figures_foam.py) |

## Contents

1. [The idea in one minute](#1-the-idea-in-one-minute)
2. [What each view shows](#2-what-each-view-shows)
3. [The equations](#3-the-equations)
4. [Liquid solver: PIC and APIC](#4-liquid-solver-pic-and-apic)
5. [Making waves](#5-making-waves)
6. [Whitewater: spray, foam and bubbles](#6-whitewater-spray-foam-and-bubbles)
7. [From particles to a surface](#7-from-particles-to-a-surface)
8. [Drawing the whitewater](#8-drawing-the-whitewater)
9. [A second solver: SPH](#9-a-second-solver-sph)
10. [Numbers](#10-numbers)
11. [What is simplified](#11-what-is-simplified)
12. [Where to find it in the code](#12-where-to-find-it-in-the-code)
13. [References](#13-references)
14. [Credit and license](#14-credit-and-license)

**Notation.** $`h`$ is the cell size, $`\Delta t`$ the time step, $`\mathbf{x}_p, \mathbf{v}_p`$ the position and velocity of particle $`p`$, $`\varphi`$ the fill fraction of a cell (0 is air, 1 is water), and $`\xi`$ a fresh random number, uniform in $`[0,1)`$. $`S(a,b;x)`$ is the smoothstep ramp from 0 at $`a`$ to 1 at $`b`$:

```math
S(a,b;x) = t^2(3-2t), \qquad t = \min\!\left(\max\!\left(\frac{x-a}{b-a},\,0\right),1\right)
```

Units are metres, seconds and radians unless stated otherwise.

---

## 1. The idea in one minute

There are two simulations, one feeding the other.

* **The liquid.** At High, about three million particles carry the water. In each step they hand their velocity to a grid, the grid makes the flow incompressible, and the particles take the corrected velocity back and move. (That is PIC/APIC. The default is its [adaptive variant](#49-adaptive-fewer-particles-in-the-deep), which gets by with about half the particles. With SPH, particles push each other directly.)
* **The whitewater.** Up to two million much smaller particles stand for trapped air. They are born where the liquid tumbles or collides, and are then carried by it. They do not push back on the liquid.

Then the picture: the liquid particles are turned into a smooth surface, and the whitewater is drawn on, in and above it.

![One time step, and one frame](docs/images/pipeline.svg)

The box in the middle matters. Whitewater and rendering never look inside the liquid solver. They only read that shared state, so [a second solver, SPH, can take its place](#9-a-second-solver-sph).

Here are both at work on the same block of water:

![The same dam break with both solvers, animated](docs/images/solvers-3d.svg)

*Computed by [small Python versions](docs/figures3d.py) of the two solvers, with the formulas of this page, but without rock, waves and whitewater. The grid version is simplified: a cell is either water or air, without the sub-cell surface of [section 4.6](#46-pressure), and the pressure is solved exactly instead of in sweeps.*

## 2. What each view shows

All five pictures show the same instant. The app can switch between them at any time, or compare two with a divider.

### Beauty

![Beauty view](docs/images/view-beauty.jpg)

The finished picture. Look for:

* **White, grey and clear foam.** Only piled-up foam is white. A thin film takes the colour of the water below it.
* **Milky teal water** next to the breaking wave. Those are bubbles still under the surface, scattering light.
* **Dark, sharp-edged gaps** in the foam, where the flow has torn it open.

### Clay

![Clay view](docs/images/view-clay.jpg)

One grey material, no colour, no transparency. This is the view for judging **shape**. The water is the smooth part. The brighter, granular part is foam, which has a small height of its own so that light catches its edges. Bumps in the smooth part would be flaws in the surface reconstruction of [section 7](#7-from-particles-to-a-surface).

### Particles

![Particles view](docs/images/view-particles.jpg)

The whitewater with nothing hidden by shading. The colour is the particle's current kind:

| Colour | Kind | Where to look |
|---|---|---|
| Mint to white | **Foam** at the surface. Brighter where many overlap | Along the crests and in the curved streaks they leave behind |
| Blue | **Bubbles** below the surface | Under the breaking wave, drawn into thin threads by small eddies |
| Orange to yellow | **Droplets** in the air. Yellow is faster | In front of the rock faces that were just hit |
| Dark blue area | The liquid surface | The liquid particles below it are not drawn, or they would hide everything else |

Streaks show the flow: foam collects where surface currents meet and leaves the places where water wells up.

### Mesh

![Mesh view, close up](docs/images/mesh-close.jpg)

The water and the rock as triangles, **one solver cell per square**, each split by a diagonal. This shows the resolution honestly. Anything smaller than a couple of squares, such as fine ripples and single foam bubbles, cannot come from the liquid solver and is added by other means. The renderer has no triangles: this view works out, per pixel, the ones a marching-tetrahedra mesh would have.

### Wetness

![Wetness view](docs/images/view-wetness.jpg)

Orange is rock that water has touched recently, dark is dry rock. Water runs from pale green where it is a thin sheet to dark blue where it is deep. A cell of rock dries with a time constant of 9 s.

---

## 3. The equations

Water at this scale is, very nearly, an incompressible fluid without viscosity. It obeys the Euler equations:

```math
\frac{\partial \mathbf{u}}{\partial t} + (\mathbf{u}\cdot\nabla)\,\mathbf{u} = -\frac{1}{\rho}\nabla p + \mathbf{g}, \qquad \nabla\cdot\mathbf{u} = 0
```

with two boundary conditions: the pressure is zero at the open surface, and water does not flow into rock, $`\mathbf{u}\cdot\mathbf{n} = 0`$.

They are solved by **splitting**, one term at a time:

1. **Advection**, the $`(\mathbf{u}\cdot\nabla)\mathbf{u}`$ term. Particles do this by simply moving. On a grid this step blurs the flow; on particles it does not.
2. **Forces**, $`\mathbf{u} \leftarrow \mathbf{u} + \Delta t\,\mathbf{g}`$.
3. **Projection.** Find the pressure that removes all divergence, then subtract its gradient.

Particles are good at the first, grids are good at the third. That is the whole reason for a hybrid method.

SPH shares the first two steps but has no projection. It lets water be compressed a little and pushes back, like a stiff spring ([section 9](#9-a-second-solver-sph)).

## 4. Liquid solver: PIC and APIC

> **Solver 1 of 2.** Everything in this section is specific to PIC/APIC (`?solver=apic`). The page starts with its adaptive variant, which differs only in what [section 4.9](#49-adaptive-fewer-particles-in-the-deep) describes. Sections 5 to 8 apply to both. The other solver is SPH, in [section 9](#9-a-second-solver-sph).

One step, in a closed box of 12 cells:

![One step of PIC and APIC, animated](docs/images/pic-apic-3d.svg)

*The velocities and pressures are computed, not drawn by hand. To keep the picture readable, there are 3 particles per cell instead of 8, and each sends its velocity to the nearest face of each direction instead of the nearest eight.*

### 4.1 The grid

![Where velocities live, and the weights of one particle](docs/images/staggered-grid.svg)

The grid is **staggered** (a MAC grid, Harlow and Welch 1965). Pressure sits in the middle of a cell. Each velocity component sits on the faces it flows through. With this layout the divergence of a cell is just what leaves minus what enters, with no averaging, and checkerboard pressure patterns cannot hide.

A particle talks to the 8 nearest faces of each component with trilinear weights. For a face at $`\mathbf{x}_i`$:

```math
w_{ip} = \prod_{a \in \{x,y,z\}} \left(1 - \frac{|x_{i,a} - x_{p,a}|}{h}\right)
```

Water starts with **8 particles per cell**. Every liquid particle has the same mass.

### 4.2 PIC or APIC: what a particle remembers

![PIC and APIC compared](docs/images/pic-apic.svg)

In the **particle-in-cell** method (PIC, Harlow) a particle stores one velocity. Each step it receives an average from the grid and gives an average back. Averaging twice per step wipes out everything smaller than a cell or two, above all rotation. PIC water is stable, but behaves like syrup.

The **affine particle-in-cell** method (APIC, Jiang et al. 2015) also stores how velocity *changes* around the particle: a 3 × 3 matrix $`\mathbf{C}_p`$, one row per velocity component. On the way to the grid, each face receives the velocity the flow has *at that face*:

```math
m_i = \sum_p w_{ip}, \qquad
u_i = \frac{1}{m_i}\sum_p w_{ip}\,\Big(v_{p,a} + \alpha\,\mathbf{c}_{p,a}\cdot(\mathbf{x}_i - \mathbf{x}_p)\Big)
```

Here $`a`$ is the component that lives on face $`i`$ and $`\mathbf{c}_{p,a}`$ is row $`a`$ of $`\mathbf{C}_p`$. After the pressure solve, the way back is:

```math
v_{p,a} = \sum_i w_{ip}\,u_i, \qquad \mathbf{c}_{p,a} = \sum_i \nabla w_{ip}\,u_i
```

With trilinear weights, $`\mathbf{c}_{p,a}`$ is exactly the gradient of the interpolated velocity. This is why it is also useful later: **whitewater reads this gradient to find turbulence, at no extra cost.**

The factor $`\alpha`$ is the *PIC to APIC* slider. 0 is pure PIC, 1 is pure APIC and the default. It is applied in every step, so its effect builds up fast: at 240 steps per simulated second, 0.95 is already visibly calmer than 1.

> **This is not the PIC/FLIP blend.** FLIP (Brackbill and Ruppel 1986; Zhu and Bridson 2005) adds the *change* of the grid velocity to the particle. It loses little energy but is noisy, so it is usually mixed with a few percent of PIC; that is where the well-known 0.95 comes from. APIC does not need that. There is no FLIP in this project.

The same moment, with nothing changed but $`\alpha`$:

| PIC, $`\alpha = 0`$ | APIC, $`\alpha = 1`$ |
|---|---|
| ![PIC](docs/images/solver-pic.jpg) | ![APIC](docs/images/view-beauty.jpg) |

After 5.5 simulated seconds the PIC run holds about a quarter of the kinetic energy per particle (0.021 against 0.076 m²/s²) and a tenth of the whitewater (69 000 against 632 000 particles). It also packs liquid particles more tightly (3.7 against 2.9 million), so the pictures, taken 8 s after a restart, compare behaviour and not equal volumes.

### 4.3 Particles to grid on a GPU

*[`p2g.wgsl`](web/src/shaders/solver/p2g.wgsl), [`sort.wgsl`](web/src/shaders/solver/sort.wgsl)*

Three million particles each add to 24 faces, and many write to the same face at once. Two ideas make this fast and repeatable.

**Integers.** Weights and momenta are multiplied by 65 536 and added with integer atomics. Integer sums do not depend on order, so the result is the same however the GPU schedules its work.

**A window in fast memory.** Every 12 steps a counting sort puts particles in memory by 4 × 4 × 4 cell block. The 256 particles of a workgroup are then neighbours in space too. They add into a private 8³ window in workgroup memory, which is written to the grid once at the end:

![Local window](docs/images/local-window.svg)

```text
for each workgroup of 256 particles, in parallel:
    window ← the 8×8×8 cells around the block of its middle particle
    for each particle p, component a, and each of the 8 faces i:
        w ← trilinear weight
        u ← v[p][a] + α · dot(C[p][a], x[i] − x[p])
        target ← window if i lies inside it, else the global grid
        atomicAdd(target.mass[i],     int(65536 · w))
        atomicAdd(target.momentum[i], int(65536 · w · u))
    add the window to the global grid
```

The few particles that have drifted out of the window still count: they write to the global grid directly.

### 4.4 Fill fraction

*[`fill.wgsl`](web/src/shaders/solver/fill.wgsl)*

Almost everything that follows needs to know *how full* a cell is. The particle count is noisy, so it is smoothed with a [1 2 1] filter along each axis:

```math
\varphi = G_{121} * \left[\min\!\left(\frac{n}{8},\,2\right) + \begin{cases}\tfrac12(1-o) & o < \tfrac12\\ 0 & \text{else}\end{cases}\right]
```

$`n`$ is the number of particles in the cell and $`o`$ the share of its volume that is not rock. In cells that are mostly rock, the second term counts half of the buried volume as water, or the wall itself would look like an open surface. The water surface is where $`\varphi = 0.5`$.

### 4.5 Forces

*[`gridupdate.wgsl`](web/src/shaders/solver/gridupdate.wgsl)*

Momentum is divided by mass, and gravity (9.81 m/s²) is added to the vertical faces. Incoming waves are imposed near two sides of the box ([section 5](#5-making-waves)). Stirring with the mouse pulls velocities towards the pointer's. When *Wave size* is set below 1, velocities are also damped, by up to 3 per second at 0, so that the sea comes to rest.

### 4.6 Pressure

*[`matrix.wgsl`](web/src/shaders/solver/matrix.wgsl), [`freesurface.wgsl`](web/src/shaders/solver/freesurface.wgsl), [`sor.wgsl`](web/src/shaders/solver/sor.wgsl), [`project.wgsl`](web/src/shaders/solver/project.wgsl)*

The pressure must cancel the divergence of the velocity. To keep constants out of the way, the solver works with $`q = p\,\Delta t/(\rho h)`$, which has the unit of a velocity. A cell counts as liquid if it holds at least one particle or if $`\varphi > 0.85`$. For a liquid cell $`c`$ with neighbours $`n`$ across faces $`f`$:

```math
\sum_{f} A_f\,\frac{q_c - q_n}{\theta_f} \;=\; -\sum_{f} A_f\, u_f\,s_f \;+\; b_c
```

$`s_f`$ is $`+1`$ on the upper and $`-1`$ on the lower faces. The three extra ingredients are what separate good water from boxy water.

![Partly open rock faces and the free surface](docs/images/boundaries.svg)

**Rock: $`A_f`$, the open fraction of a face.** The rock is a signed distance field, sampled at cell corners. Along an edge with corner distances $`a`$ and $`b`$ of opposite sign, the open part is $`\max(a,b)/|a-b|`$, and a face takes the mean of its four edges. Openings below 6 % are closed. This is the area-weighted form of Batty et al. (2007) and Ng et al. (2009): water slides along slopes instead of climbing stairs.

**Air: $`\theta_f`$, the distance to the surface.** Setting the pressure to zero in the middle of the next air cell would also give a staircase. The *ghost fluid* idea (Gibou et al. 2002) puts the zero where the surface really is:

```math
\theta_f = \mathrm{clamp}\!\left(\frac{\varphi_c - 0.5}{\varphi_c - \varphi_n},\; 0.15,\; 1\right), \qquad q_n = 0
```

with $`\varphi_c`$ kept at 0.52 or more and $`\varphi_n`$ at 0.48 or less. Between two liquid cells, $`\theta_f = 1`$. The lower limit keeps the system well conditioned.

**Volume: $`b_c`$, drift correction.** Particles slowly bunch up and spread out, and nothing in the equations above notices. So cells with no air next to them get a small divergence on purpose:

```math
b_c = \mathrm{clamp}(0.35\,e_c,\,-0.03,\,0.20)\,\frac{h}{\Delta t}, \qquad
e_c = \begin{cases}\varphi_c - 1 & \text{away from rock}\\[2pt] \max\!\left(\dfrac{n_c}{8\max(o_c,\,0.3)} - 1.35,\;0\right) & \text{next to rock}\end{cases}
```

A cell that is 10 % too full expands by 3.5 % of its volume in one step.

**Solving it.** Red-black successive over-relaxation, $`\omega = 1.8`$, starting from the pressure of the previous step:

```math
q_c \leftarrow q_c + \omega\left(\frac{r_c + \sum_n A_f\,q_n}{D_c} - q_c\right), \qquad D_c = \sum_f \frac{A_f}{\theta_f}
```

where $`r_c`$ is the right-hand side above, the sum runs over liquid neighbours, and $`D_c`$ over faces to liquid and air.

![Red-black ordering](docs/images/red-black.svg)

Active cells are first packed into lists, red and black. Most cells have open faces and water on all sides. Their coefficients are all the same, so two numbers are enough for them; only the others store all nine. Of 3.7 million cells at High, about 320 000 take part, and the solver visits only those. The number of sweeps is fixed, 36 at High. What remains is 3 to 5 % of the right-hand side ([section 10](#10-numbers)); the warm start and the drift correction keep that from building up.

**Projection.** Finally the gradient is subtracted, on every face with liquid on at least one side:

```math
u_f \leftarrow u_f - \frac{q_{\text{upper}} - q_{\text{lower}}}{\theta_f}
```

*Upper* and *lower* are the cells on either side of the face along its axis. Faces that are closed by rock are set to zero. On the sides of the box the velocity is kept as it was imposed.

### 4.7 Grid to particles, and moving

*[`g2p.wgsl`](web/src/shaders/solver/g2p.wgsl), [`gather.wgsl`](web/src/shaders/solver/gather.wgsl)*

Near the surface some of the 8 faces around a particle hold no usable velocity. Each face therefore carries a mark: *untouched*, *touched by particles*, or *solved*. The sampler uses the best class present and replaces the others by its mean. This takes the place of a separate extrapolation pass. A particle with no usable vertical face just falls.

Then each particle moves with the midpoint rule:

```math
\mathbf{x}_{\text{mid}} = \mathbf{x}_p + \tfrac12\Delta t\,\mathbf{v}_p, \qquad \mathbf{x}_p \leftarrow \mathbf{x}_p + \Delta t\,\mathbf{u}(\mathbf{x}_{\text{mid}})
```

If it ends closer to the rock than $`0.12\,h`$, it is pushed out along the normal and loses the part of its velocity that points into the rock. It keeps the rest, so water slides freely. In crowded cells next to rock, some particles are nudged outwards. Speed is limited to 6 m/s.

### 4.8 One step in full

```text
every 12th step: sort particles by block
P2G              particles → face weights and momenta, cell counts
fill             smoothed fill fraction φ
grid update      velocity = momentum / weight; gravity; incoming waves
matrix           openings, surface distances, drift correction → red and black lists
SOR              22 to 44 sweeps
project          subtract the pressure gradient
G2P              velocity and gradient back to particles; move; collide
seed             top up the open-sea side
whitewater       emit → count → cohesion → move                         (section 6)
```

Most of the box is air or rock. After P2G, the tiles of 4 × 4 × 8 cells near water are listed ([`tiles.wgsl`](web/src/shaders/solver/tiles.wgsl)), and the grid passes from *fill* to *project* visit only those, about a quarter of the grid.

### 4.9 Adaptive: fewer particles in the deep

*[`merge.wgsl`](web/src/shaders/solver/merge.wgsl), [`split.wgsl`](web/src/shaders/solver/split.wgsl), [`coarsen.wgsl`](web/src/shaders/solver/coarsen.wgsl), [`refine.wgsl`](web/src/shaders/solver/refine.wgsl), the default*

About 80 % of the particles at Medium are more than three cells below the surface, where nobody sees them. This variant of the solver spends less on them, in two ways.

**Heavy particles.** Before each sort, light particles at least four cells from air are merged in groups of four within a cell. One of the group survives and takes over the mass of all. As soon as a heavy particle comes within three cells of air, or next to rock, it is split into four again, at the corners of a small tetrahedron. Each part moves as $`\mathbf{v}_p + \mathbf{C}_p\,\mathbf{d}`$ at its offset $`\mathbf{d}`$. The offsets add up to zero, so splitting keeps mass and momentum exactly. Merging keeps the mass, and the momentum on average. The gap between three and four cells stops particles from going back and forth. At the surface nothing changes: there are eight particles per cell, as before.

**A coarse grid for the pressure.** A sweep passes a correction on by one cell only, so errors as wide as the inlet take many sweeps. Blocks of 2 × 2 × 2 cells share one unknown on a coarse grid, where such errors are half as many cells wide and a sweep costs an eighth:

```text
2 sweeps
residual of each cell → summed per block of 2×2×2
9 to 22 sweeps on the coarse grid
add 1.9 × the block's answer to its cells
4 sweeps
```

The factor 1.9 makes up for the steps between blocks, which cost more energy than the smooth ramp they stand for.

| RTX 5090, GPU time | PIC / APIC | Adaptive |
|---|---|---|
| High: step / surface | 2.36 / 0.96 ms | 1.73 / 0.74 ms |
| Medium: step / surface | 1.39 / 0.55 ms | 1.11 / 0.48 ms |
| Liquid particles at Medium | 1.5 M | 0.8 M |
| Error in speed from the pressure solve, Medium | 0.6 mm/s | 3.2 mm/s |

**What it costs.** The surface moves as fast as with PIC/APIC, but the deepest water is slower, 0.29 instead of 0.46 m/s in one comparison. The error from the pressure solve is larger, though still under 1 % of the usual speed at Medium. In return, deep water stays closer to eight particles' worth of mass per cell, where PIC/APIC sometimes packs several times as many.

None of the parts is new. Adaptive particle sizes for liquids go back to Hong et al. (2008) and Ando et al. (2012), narrow-band methods drop deep particles entirely (Ferstl et al. 2016), and multigrid is older than all of them. The combination is chosen for small graphics chips: it needs no second kind of grid for the velocity, and works in fixed memory.

---

## 5. Making waves

*[`waves.wgsl`](web/src/shaders/shared/waves.wgsl), [`waves.ts`](web/src/sim/waves.ts)*

![Shape of a surge, and where it is imposed](docs/images/waves.svg)

The solver box is about 2 × 1.7 m, far too small to grow its own swell. Waves enter through a band along two sides. In it, velocities (of the grid, or of the particles with SPH) are pulled towards those of an analytic sea, and particles are added or removed to match its height. Everywhere else the water is free: how a wave steepens, breaks and runs up the rock is up to the solver.

**Long waves** travel along a fixed direction $`\mathbf{d}`$ at the shallow-water speed $`c = \sqrt{g H_0}`$, with depth $`H_0 = 0.28`$ m. A surge of amplitude $`a`$ and duration $`w`$ is a steep crest with a trough before and after it. With $`t`$ the time since the crest passed:

```math
\eta = a\left[\mathrm{sech}^2\frac{t}{w} - 0.30\,\mathrm{sech}^2\frac{t + 2.6w}{1.5w} - 0.15\,\mathrm{sech}^2\frac{t - 3w}{1.6w}\right]
```

The $`\mathrm{sech}^2`$ is the profile of a solitary wave. The trough in front makes the water draw back before each wave, as on a real shore. Conservation of mass for a wave travelling at speed $`c`$ gives the matching flow:

```math
u = c\,\frac{\eta}{H_0 + \eta}
```

**Short waves** are 12 sine waves with lengths of about 0.1 to 0.6 m, in random directions within 66° of the main one. Their frequency follows the dispersion relation of gravity waves in water 0.3 m deep, $`\omega^2 = g k \tanh(0.3\,k)`$, and their motion fades with depth as $`e^{kz}`$. Two small, longer sine swells are added on top.

Seven surges, with amplitudes from 24 to 66 mm, repeat every 9.4 s with small variations. All wave heights are then multiplied by 1.25, because the grid damps waves (by 1.6 with SPH, see [section 9.9](#99-compared)). A very weak current, steered by the mean water level in the inlet, makes up for lost or gained water.

---

## 6. Whitewater: spray, foam and bubbles

The liquid solver knows nothing about air. Yet what people recognise as "real water" is mostly air: droplets thrown up, a white sheet left behind by a breaking wave, a milky cloud below it. These are three states of the same thing, and are simulated as one kind of particle.

![Close-up of foam](docs/images/foam-close.jpg)

The starting point is Ihmsen et al. (2012), *Unified Spray, Foam and Air Bubbles for Particle-Based Fluids*. The main differences:

| | Ihmsen et al. 2012 | Here |
|---|---|---|
| Trapped air is found by | comparing velocities of neighbouring particles | the velocity gradient APIC already has |
| Wave crests | a separate curvature term | covered by the spin of the water |
| Kind is decided by | number of fluid neighbours | fill fraction $`\varphi`$ |
| Foam | carried by the fluid | also swirls, crowds, clings, tears and drains |
| Lifetime | set by how much is generated at once | random, up to 9 s, and used up at a rate that depends on the foam around it |
| Bubble sizes | one | fine ones, and a few large ones that grow in quiet water and burst in a crash |

### 6.1 Life of a particle

![Life of a whitewater particle](docs/images/whitewater-lifecycle.svg)

A particle has a position, a velocity, a random identity, a **kind** and an amount of **life** left. The kind is not fixed. It is worked out again at each update, from the fill fraction where the particle is:

```text
buried ← φ(x) ≥ 0.80,  or φ(x) > 0.55 and φ(two cells above) > 0.6
air    ← φ(x) < 0.10,  and, if it was not spray already:
                       φ(x) < 0.05 and φ(1.4 cells below) < 0.05
kind   ← spray if air,  else bubble if buried,  else foam
```

The extra condition for *air* is hysteresis. Foam rides just at the edge of the water, where $`\varphi`$ is small, and without it would flicker between foam and spray.

### 6.2 Birth: where is air trapped?

*[`emit.wgsl`](web/src/shaders/whitewater/emit.wgsl)*

Each liquid particle asks in each step whether it should release whitewater. It only may if it is **near open air**:

* its cell is neither empty nor full, $`0.06 \le \varphi \le 0.93`$, and
* at least one of the cells two steps up or two steps to the side has $`\varphi \le 0.4`$.

Water only takes in air when its surface breaks. That happens in two ways, and both need speed:

![When water traps air: swaying, slamming and tumbling](docs/images/foam-birth-anim.svg)

*The bars show the two measurements, the green stretch the range over which the birth rate rises.*

**Is the water churning?** The velocity gradient $`\mathbf{C}`$ of the particle holds the answer. Two parts of it matter:

```math
\begin{aligned}
\text{squeeze:}\quad & \mathbf{s} = \min\!\big((C_{xx},\,C_{yy},\,C_{zz}),\,0\big)\\
\text{spin:}\quad & \mathbf{r} = \tfrac12\,\big(C_{xy}-C_{yx},\;C_{xz}-C_{zx},\;C_{yz}-C_{zy}\big)
\end{aligned}
```

* **Slamming.** Water that runs into rock or into other water is squeezed. Only negative values count: water pulled apart traps nothing.
* **Tumbling.** A crest that rolls over spins, and folds air in. $`2\,|\mathbf{r}|`$ is the vorticity.

The stronger of the two counts:

```math
\Omega = \max\!\big(2\,|\mathbf{r}|,\;3.5\,|\mathbf{s}|\big)\;\sqrt{\frac{h}{0.012}}
```

Spin alone would come too late. When a wave hits the rock the water is squeezed first and starts to tumble a moment afterwards, so the first impact would leave no foam. The root roughly cancels the effect of the cell size: finer grids resolve steeper gradients, and foam should not depend on the quality setting. The adaptive solver and SPH blur gradients a little, so their $`\Omega`$ is multiplied by 1.2 and 1.4.

**Is it fast?** Water that only sways also spins and rubs along the rock, but its surface stays whole. It moves at up to about 0.2 m/s. Breaking waves reach 1 to 2.6 m/s.

The number of new particles per liquid particle per second is

```math
R = 75\,k\;\,\mathrm{clamp}\!\left(\frac{\Omega - 30\,\text{s}^{-1}}{70\,\text{s}^{-1}},\,0,\,1\right)\,S(0.5,\,1.0;\,|\mathbf{v}|)
```

where $`k`$ holds the *Amount* slider and a factor that keeps foam per area the same at every quality level. In a step a particle releases $`\lfloor R\,\Delta t + \xi \rfloor`$ of them, which is right on average even when $`R\,\Delta t`$ is far below 1.

![How the birth rate is found](docs/images/emission.svg)

This is what it does to the first wave after a restart. The water is calm at first, and foam appears where it hits the rock and where the crest breaks:

![The first wave hits the rock](docs/images/foam-birth.jpg)

**How hard is the crash?** A second measure mixes squeeze, spin and the shear $`\mathbf{e} = \tfrac12(C_{xy}+C_{yx},\,C_{xz}+C_{zx},\,C_{yz}+C_{zy})`$ into one velocity difference across a cell, and gives a strength between 0 and 1:

```math
D = 0.42\,h\,\sqrt{\frac{0.012}{h}}\;\sqrt{2.6\,|\mathbf{s}|^2 + 0.8\,|\mathbf{e}|^2 + 0.5\,|\mathbf{r}|^2}, \qquad F = S(0.10,\,0.60;\,D)\;S(0.3,\,2.0;\,|\mathbf{v}|)
```

$`F`$ sets how deep the air is carried, and $`D`$ how much fine spray there is.

**The newborn.** Its start is chosen like this:

```text
if φ < 0.36 and |v| > 0.9 m/s and ξ < 0.46:            # thin, fast water: a splash
    spray, a large drop
    v    ← (1 … 1.25) · v + random(−1 … 1) · 0.22 · |v| # a little faster than the water, and scattered
    life ← 3
else:
    foam (it becomes a bubble at once if it is under water)
    x    ← x − (0, 0, 0.06 m · F · ξ³)                  # beaten under, most of them hardly at all
    v    ← v
    life ← mix(shortest, 9, ξ)                          # shortest: 0.2 in calm water, 1.7 where it spins
```

Every life between the shortest and 9 is equally likely. With one fixed lifetime a whole patch would vanish at once.

**Foam from the open sea.** Inside the wave band of [section 5](#5-making-waves) the rule above is switched off. There a second, much simpler source lets foam drift in from outside the box, in a lacy pattern made from noise. With small waves it also lays down some old foam: threads along the borders of slowly wandering cells about 10 cm wide (Worley 1996), and small islands, 1 to 3 cm wide, in the open holes between them ([`threads.wgsl`](web/src/shaders/whitewater/threads.wgsl)). The smaller the waves, the fewer places have any, and without waves both sources are shut. Foam is what waves leave behind.

**Storage.** New particles go into a ring buffer and replace the oldest. There is no list of free slots to manage.

### 6.3 Spray

*[`diffuse.wgsl`](web/src/shaders/whitewater/diffuse.wgsl), [`emit.wgsl`](web/src/shaders/whitewater/emit.wgsl), [`drift.wgsl`](web/src/shaders/whitewater/drift.wgsl), [`droplet.wgsl`](web/src/shaders/whitewater/droplet.wgsl)*

![Spray in front of the rock](docs/images/spray-particles.jpg)

Droplets in the air have three sources: large drops, fine spray, and loose bits of the liquid itself.

**Large drops** are the *spray* of section 6.2. They fly on their own and only feel gravity and air:

```math
\mathbf{v} \leftarrow (1 - \gamma\,\Delta t)\,\mathbf{v} + \Delta t\,\mathbf{g}, \qquad \mathbf{x} \leftarrow \mathbf{x} + \Delta t\,\mathbf{v}, \qquad \gamma = \frac{0.54}{0.35 + \xi_p}\ \text{s}^{-1}
```

$`\xi_p`$ belongs to the droplet and stays the same, so $`\gamma`$ lies between 0.4 and 1.5 per second. Some droplets carry far and some fall short, and a splash opens into a fan instead of staying a clump. (Real drag on such drops grows with the square of the speed. The linear form is cheaper and looks the same over these short flights.)

A droplet that hits rock is gone. One that lands on water becomes foam, with at most 0.35 of life left: a brief white fleck.

**Fine spray** makes a splash look wet instead of coarse. It has a pool of its own with 131 072 slots, so it never takes a slot from foam. The *Amount* slider for spray adds fine droplets and leaves the foam as it is. They are born where thin water ($`\varphi < 0.36`$) is fast and torn. Per liquid particle and second there are

```math
R_\text{fine} = 900\,k'\;S(0.10,\,0.50;\,D)\;S(0.8,\,2.4;\,|\mathbf{v}|)
```

of them, where $`k'`$ holds the slider and a factor for the number of liquid particles. Each droplet has a diameter $`d`$ between 0.28 and 1.1 mm, mostly small, and everything else follows from it. In still air it ends up falling at $`w`$, and it gets there within a time of about $`\tau`$:

```math
w = \frac{4.2\,d^2}{d + 0.06}\ \text{m/s}\quad (d\ \text{in mm}), \qquad \tau = \frac{w}{g}
```

$`w`$ is an approximation: quadratic for tiny droplets, where drag is viscous, and close to linear for larger ones. It gives 1 m/s at 0.28 mm and 4 m/s at 1 mm. With the speed of the air $`\mathbf{a}`$, a light breeze with small eddies, one step is

```math
\mathbf{v} \leftarrow \mathbf{v}_\infty + (\mathbf{v} - \mathbf{v}_\infty)\,e^{-\Delta t/\tau}, \qquad \mathbf{v}_\infty = \mathbf{a} - w\,\hat{\mathbf{z}}
```

This is the exact solution of linear drag, so it is stable for any droplet and step. Because $`\tau = w/g`$, a droplet at rest starts out in free fall. It is gone when it touches rock or water, or after 0.4 to 1.9 s at the latest.

Much finer mist is left out on purpose. Droplets of 0.05 mm hang in the air, and drawn as a haze over a scene two metres wide they looked like smoke or a hot spring.

**Loose liquid.** Liquid particles that have left the body of the water cannot form a surface on their own, so they are drawn as droplets too. They are still part of the liquid and keep their mass.

### 6.4 Bubbles

Air that was beaten under is carried by the water and rises through it:

```math
\mathbf{v} = \mathbf{u}(\mathbf{x}) + (0.06 + 0.32\,\xi_p^2)\,\hat{\mathbf{z}}\ \ \text{m/s}
```

There is no buoyancy force here, but a rise *speed*. A small bubble reaches its final speed within a few hundredths of a second, so its acceleration can be left out. The square makes slow bubbles common and fast ones rare. After a crash the big ones are up in no time, while the fine ones hang in the water as a milky cloud. That order is one of the strongest signs of real whitewater.

Under water, life runs at only 0.12 per second, so most bubbles make it to the surface. There they turn into foam and *then* start to age. This is why foam keeps welling up for a while behind a wave that has already passed.

Two details keep bubbles from collecting in one place. Without them, thousands ended up within a few millimetres, pressed into hollows of the rock, and showed as glowing squares in the water.

* **At rock they slide.** Within one cell of a wall, the part of $`\mathbf{v}`$ that points into the rock is removed.
* **In a crowd they scatter.** Each bubble takes a random walk whose diffusion grows with the number of bubbles around it, from zero below 3 per cm³ to 20 cm²/s at 40 per cm³. (These are simulated bubbles, on the scale of the milky water.)

### 6.5 Foam

Foam does the most, and is the hardest to get right. Carrying it with the water alone gives a cloud of dots that spreads until it looks like dust. Real foam does the opposite: bubbles find each other, stick, and make room for the big ones among them.

![Foam gathers into rafts, large bubbles grow and burst](docs/images/foam-rafts-anim.svg)

Five things are added to the velocity $`\mathbf{u}`$ of the water:

```math
\mathbf{v}_{\text{foam}} = \mathbf{u} + \underbrace{\mathbf{v}_{\text{surface}}}_{\text{stay on top}} + \underbrace{\mathbf{v}_{\text{swirl}}}_{\text{lace}} \underbrace{-\,\nabla U}_{\text{cohesion}} + \underbrace{\mathbf{v}_{\text{jitter}}}_{\text{diffusion}} + \underbrace{\mathbf{v}_{\text{elbow}}}_{\text{no overlap}}
```

**Staying on the surface.** Foam floats, so it is steered along $`\nabla\varphi`$ to the level $`\varphi = 0.45`$:

```math
\mathbf{v}_{\text{surface}} = 12\,\text{s}^{-1}\;\frac{\nabla\varphi}{|\nabla\varphi|}\;\mathrm{clamp}\!\left(\frac{0.45 - \varphi}{|\nabla\varphi|},\,-0.6h,\,0.6h\right)
```

The fraction is one Newton step to the surface. The factor closes the gap with a time constant of 1/12 s, softly enough not to jitter.

**Swirl.** Eddies smaller than a cell are missing from the solver, but they are what draws foam into lace. They are replaced by *curl noise* (Bridson et al. 2007), the rotated gradient of a noise field $`N`$:

```math
\mathbf{v}_{\text{swirl}} \propto 0.012\;\mathrm{clamp}\!\left(\frac{\omega - 6}{29},\,0,\,1\right)\left(\frac{\partial N}{\partial y},\,-\frac{\partial N}{\partial x}\right)
```

Such a field has no divergence, so it stirs the foam without making it pile up or thin out by itself. Two sizes are used, with cells of about 4 cm and 1.6 cm, and both change over time. $`\omega`$ is the vorticity of the water in 1/s, on the scale of the Medium grid: foam is stirred only where the water spins, and barely even there. Strong eddies would grind the edges of rafts to powder.

**Cohesion.** *[`raft.wgsl`](web/src/shaders/whitewater/raft.wgsl), [`cohere.wgsl`](web/src/shaders/whitewater/cohere.wgsl)*
Real foam is held together by surface tension, and bubbles that are squeezed push back. Doing this between two million particles would need a neighbour search. Instead foam is counted on a flat grid of 6 mm cells, seen from above, and blurred a little. That gives the **cover** $`r`$, where 1 is one closed layer. Foam then slides down the slope of a potential:

```math
U = 9\times10^{-4}\,\big(\min(r,\,3) - 0.55\big)^2 \;-\; 1.2\times10^{-3}\;\ln\!\big(G_\sigma * \min(r,\,1.6) + 0.02\big)
```

$`G_\sigma`$ is a Gaussian blur with $`\sigma = 36`$ mm, and $`U`$ is in m²/s.

![Foam cohesion](docs/images/foam-cohesion.svg)

The first term is *contact*. Bubbles that touch hold on to each other, so up to about half a layer the potential falls and specks close up. Beyond that it rises and pushes crowds apart. Between the two, foam separates into rafts of about one layer with open water around them, much as oil and water part, and the rafts get round, crisp edges.

The second term gathers foam over a wider range: every speck drifts towards the centre of the foam within about 10 cm. For a Gaussian neighbourhood of density $`\rho`$ that centre lies at a distance of $`\sigma^2\,\nabla \ln(G_\sigma * \rho)`$, so no neighbour search is needed. Because of the logarithm only *relative* differences count, and sparse specks gather as readily as dense foam. Waves keep tearing the rafts apart, and the result is a net. On a calm sea nothing tears them, and with this potential every net would shrink to round blobs.

So as the waves get smaller, $`U`$ is blended into another potential. The pull is 65 % weaker in it, crowding pushes much more softly, and foam is drawn towards the middle of the nearest thread or island ([`threads.wgsl`](web/src/shaders/whitewater/threads.wgsl)). Pull and push balance in a rounded ridge: foam is thickest along the middle of a thread and thins out towards its edges.

In a wide, even area the balance tips at $`r \approx 1.1`$. The speed from both terms is limited to 0.32 m/s. Try the *Cohesion* slider.

**Jitter.** A small random walk. Its steps shrink with $`\sqrt{\Delta t}`$, so it spreads foam equally at any time step. In loose foam its diffusion coefficient is about $`2.5\times10^{-6}`$ m²/s.

**Elbow room.** *([`scatter.wgsl`](web/src/shaders/whitewater/scatter.wgsl))* Bubbles cannot overlap. A second, finer map with 2 mm cells remembers one foam particle per cell and how much room it takes. Every particle looks at the 5 × 5 cells around it and moves away from those it touches. Two particles share the way by their masses, which grow with the cube of the radius $`\rho`$:

```math
\Delta\mathbf{x}_i \propto \sum_j \frac{\mathbf{x}_i - \mathbf{x}_j}{|\mathbf{x}_i - \mathbf{x}_j|}\;\max\!\big(\rho_i + \rho_j - |\mathbf{x}_i - \mathbf{x}_j|,\,0\big)\;\frac{\rho_j^3}{\rho_i^3 + \rho_j^3}
```

So a large bubble hardly moves, and the fine ones arrange themselves in a ring around it. This is what packs foam into an even, closed sheet.

**Large bubbles need rest.** At Medium about one foam particle in twenty may become a single larger bubble ([section 8](#8-drawing-the-whitewater)), but not at any time. Each particle remembers in six bits how long the water around it has been quiet. In churning water this *rest* falls to zero within a fraction of a second, and in quiet water it takes three seconds to fill up. The radius of a large bubble is multiplied by it. In a crash there is only fine froth, and the big bubbles appear afterwards, while the foam lies still.

**Rafts are calmer.** Where foam is dense it acts like a skin. With $`H = S(0.10,\,0.9;\,r)`$, swirl is reduced by up to 60 % and jitter by up to 90 %.

### 6.6 How foam disappears

![How long foam lasts](docs/images/foam-lifetime.svg)

Life is a stock that is used up at a rate that depends on the state:

| State | Life used per second | What it stands for |
|---|---|---|
| Bubble under water | 0.12 | Air cannot escape there |
| Large drop in the air | 0.3 | |
| Foam in a dense raft | 0.95 | Water drains out slowly |
| Loose foam | 1.9 | A thin film tears |
| Every layer on top of the first | + 1.8 | What lies on top drains first |

Between raft and loose, the rate is blended with $`H`$. This creates a useful feedback. Where a sheet gets thin, $`r`$ falls, foam there dies faster, and the hole grows. Sheets therefore **tear into holes and threads** and do not simply fade, which is how real foam ends. The last row keeps rafts close to a single layer, thin enough for light to pass. On a calm sea it is up to 80 % smaller, so that foam can pile up along the middle of the threads.

A large bubble also shrinks as its life runs out, so it never blinks away at full size.

### 6.7 The whole step

```text
emit        each liquid particle near air: work out Ω, R, D, F → release large drops, foam and fine spray
drift       each fine droplet: fall, or end at rock or water
scatter     count foam per 6 mm cell, bubbles per 2h cell; note one foam particle per 2 mm cell
raft        blur the foam count → cover r
cohere      blur widely → potential U
move        for each whitewater particle:
                kind ← spray, foam or bubble, from φ
                move as in 6.3, 6.4 or 6.5
                foam: rest ← up in quiet water, down in churning water
                life ← life − rate · Δt
                push out of rock; drop it if it left the box
volume      bubble count → 3D texture, for milky water
```

Foam and bubbles change slowly, so half of them get the full update in one step and the other half in the next. In between they drift with their last velocity.

---

## 7. From particles to a surface

*[`splat.wgsl`](web/src/shaders/surface/splat.wgsl), [`resolve.wgsl`](web/src/shaders/surface/resolve.wgsl), [`water.wgsl`](web/src/shaders/surface/water.wgsl)*

![From particles to a surface](docs/images/surface.svg)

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

## 8. Drawing the whitewater

Physics decides where foam is. Whether it *looks* like foam is decided here.

**Why is foam white?** Nothing in it is. It is water and air, both clear. What we see is the sky, mirrored in many thousand walls:

![Why foam is white](docs/images/foam-light-anim.svg)

A bubble is air inside something denser. Light that meets its wall at a steep enough angle cannot get in and is reflected completely. So each bubble has a clear, dark middle and a bright ring, and where many are packed together the rings merge into white. The diagram works this out with Fresnel's equations and an index of refraction of 0.8. (For air in plain water it would be 0.75.) The shaders take a shortcut, because light also bounces from bubble to bubble: foam gets a cover that grows with its thickness, and on top of it each bubble is shaded by its shape.

**From afar** *([`foam.wgsl`](web/src/shaders/whitewater/foam.wgsl))* single bubbles are smaller than a pixel. Each particle adds a soft, wide and faint spot to an image of foam thickness, so neighbours melt into sheets with round edges. A second channel keeps a tiny sharp dome per particle and gives the sheet its grain.

**Close up** *([`domes.wgsl`](web/src/shaders/whitewater/domes.wgsl), [`domesize.wgsl`](web/src/shaders/whitewater/domesize.wgsl))* the bubbles themselves are drawn. Most foam particles are a small patch of packed fine bubbles, 0.2 to 0.3 mm in radius, with three slightly wider, clear ones among them. Where the ray meets the water, the shader looks at the nine nearest bubbles of the patch and shows the one that reaches highest there, with the squared height $`\rho^2 - d^2`$ at a distance $`d`$ from its middle. That presses neighbours together along straight walls, as in real foam. They get no outlines, only a brighter side and slightly lighter walls, so from a step away they blur into an even white. A film of foam joins the patches where they lie close together.

The rest are single, larger bubbles: at Medium about one particle in thirty is a bubble of 0.4 to 1.2 mm in radius, and one in a hundred is a big one of 1.2 to 2.4 mm. In both groups the small sizes are the most common. Lower levels have fewer particles and draw a larger share of them as single bubbles, so their number stays about the same. A large bubble is a sphere that sits deep in the water, so only a flat dome looks out. It is clear, with a narrow band of light along its far edge that mirrors the sky, and it wears a collar of fine bubbles.

A large bubble needs rest, as explained in [section 6.5](#65-foam), and company: its radius is also multiplied by $`S(0.25,\,0.70;\,r)`$. Outside a raft it is one more fine patch. Otherwise big clear balls would drift about on open water, which looks wrong at once.

![Quiet foam, close up](docs/images/foam-bubbles.jpg)

*Quiet water, close up, at a wave size of 0.15: threads of fine bubbles, thickest along the middle, with a few large ones pressed in between and small islands in the holes.*

**Colour comes from thickness and light.** Foam itself has next to none. A thin film lets the water through, a thicker one is a cool blue-grey, and only a pile gets close to white. On top of that, slopes that face the sun are lit warmly, while the others only get the dim, bluish light of the sky. Without these differences foam looks like paint.

![A bubble resting in the water](docs/images/bubble-dome.svg)

Drawing whole spheres on top of the water is a common mistake: it looks like scattered pearls. A bubble at the surface is mostly under it.

**Bubbles under water** are not drawn one by one, except that those just below the surface still add to the foam image, fading out within a few centimetres. Their number per volume goes into a 3D texture. The ray through the water collects light scattered by them on top of the absorption of the water, and the result is the milky teal below a breaking wave.

**Droplets** *([`drops.wgsl`](web/src/shaders/whitewater/drops.wgsl))* are stretched along their motion as in a short camera exposure. A drop thinner than a pixel is drawn one pixel wide and fainter, so it does not flicker. Fine spray *([`mist.wgsl`](web/src/shaders/whitewater/mist.wgsl))* is drawn as faint streaks about a pixel wide, brighter when the droplets are between the camera and the sun.

| Close-up: finished picture | The same place as particles |
|---|---|
| ![Foam](docs/images/foam-close.jpg) | ![Particles](docs/images/foam-close-particles.jpg) |

On the left, sheets of packed fine bubbles after a crash, and thin foam breaking into small clusters. On the right, mint foam gathers in the same bands, while blue bubbles below it follow eddies you cannot see from above.

With *Wave size* turned down, the crash is gone and some old foam is left: a net of threads and small islands that drifts, tears and closes again. Here it is at 0.3. At 0 the water is almost clear.

![A calm sea](docs/images/calm-sea.jpg)

---

## 9. A second solver: SPH

*[`shaders/sph/`](web/src/shaders/sph/), chosen with* Solver *in the panel or with `?solver=sph`*

![A wave breaking in the inlet, simulated with SPH](docs/images/sph-beauty.jpg)

*SPH on High, 6 simulated seconds after a restart.*

> **Solver 2 of 2.** Everything in this section is specific to SPH, and takes the place of [section 4](#4-liquid-solver-pic-and-apic). Waves, whitewater, surface and views use the same code for both. Wave height and the ageing of foam are set a little differently ([9.7](#97-handing-over-to-the-rest), [9.9](#99-compared)).

### 9.1 The idea: no grid, only neighbours

*Smoothed particle hydrodynamics* (SPH) also carries the water on particles. The difference is where pressure comes from.

![Two ways to find the pressure](docs/images/sph-idea.svg)

SPH reads any quantity $`A`$ of the fluid as a weighted mean over the particles nearby:

```math
A(\mathbf{x}) = \sum_j V_j\,A_j\,W(|\mathbf{x} - \mathbf{x}_j|)
```

$`V_j`$ is the volume a particle stands for, and the *kernel* $`W`$ is a smooth bump that falls to zero at the distance $`R`$. Every term of the equations in [section 3](#3-the-equations) becomes a sum over neighbours:

| | PIC / APIC | SPH |
|---|---|---|
| Advection | particles move | particles move |
| Pressure | one equation system for the whole grid | each particle, from its own density |
| Incompressible | yes, up to the error of the solver | nearly: water is a stiff spring |
| A push travels | through all the water in one step | from neighbour to neighbour, a short way per substep |
| Costs time | sweeps of the pressure solver | finding and reading neighbours, several times per step |

Particles start half a cell apart, as with the grid solver, and feel each other within $`R = 0.8575\,h`$, which is 1.715 times their spacing. In still water that is about 20 neighbours.

One particle and its surroundings, in water that starts out far too dense:

![One step of SPH, animated](docs/images/sph-3d.svg)

*Densities, pushes and motion are computed with the formulas below. The crowding is exaggerated, and the last part shows many substeps, slowed by extra damping so that the particles settle.*

### 9.2 Density, twice

*[`sphdensity.wgsl`](web/src/shaders/sph/sphdensity.wgsl), [`sphkernel.wgsl`](web/src/shaders/sph/sphkernel.wgsl)*

With $`q = |\mathbf{x}_i - \mathbf{x}_j| / R`$ and the volume $`V_0 = (h/2)^3`$ of a particle at rest, each particle has two densities, both relative to water at rest:

```math
\rho_i = \frac{V_0}{1.06}\sum_j \frac{15}{2\pi R^3}(1-q)^2, \qquad \rho^\text{near}_i = V_0\sum_j \frac{15}{\pi R^3}(1-q)^3
```

The sums include the particle itself. (1.06 corrects for adding up a few points instead of integrating.) This is the *double density* of Clavet et al. (2005).

![What one neighbour adds, and the pressure that follows](docs/images/sph-density.svg)

**Why two?** The first density only says how crowded a place is. Two particles on the same spot and two at a small distance count almost the same, so nothing would keep particles from clustering in pairs. The near density is steeper. It hardly notices the usual spacing, but rises quickly when two particles almost touch, and pushing against it keeps them evenly spread.

### 9.3 Pressure and viscosity

*[`sphpressure.wgsl`](web/src/shaders/sph/sphpressure.wgsl)*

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

*[`sphwalls.wgsl`](web/src/shaders/sph/sphwalls.wgsl)*

Rock holds no particles, so next to it the sums come out too low. A common cure is to fill walls with fixed particles. Here the missing part is worked out instead: it is the integral of the weight over everything behind a flat wall at distance $`d = qR`$, and the signed distance field of the rock supplies $`d`$.

![The part that is missing at a wall](docs/images/sph-wall.svg)

```math
\rho_\text{wall}(q) = 15\left(\tfrac{1}{30} - \tfrac{q}{12} + \tfrac{q^3}{6} - \tfrac{q^4}{6} + \tfrac{q^5}{20}\right)
```

```math
\rho^\text{near}_\text{wall}(q) = 30\left(\tfrac{1}{60} - \tfrac{q}{20} + \tfrac{q^3}{6} - \tfrac{q^4}{4} + \tfrac{3q^5}{20} - \tfrac{q^6}{30}\right)
```

Both are $`\tfrac12`$ right at the wall, because half of the sphere lies behind it, and 0 at $`q = 1`$. Their slopes give the push away from the wall, as if water of the same pressure stood behind it. The wall never pulls. A particle that still comes closer than $`0.12\,h`$ is moved out along the normal and loses the part of its velocity that points into the rock, as in [section 4.7](#47-grid-to-particles-and-moving). The sides of the box work the same way.

Treating the rock as flat is fair, because $`R`$ is only about 1 cm. In sharp corners the share of the wall is an estimate.

### 9.5 Finding neighbours on a GPU

*[`sphsort.wgsl`](web/src/shaders/sph/sphsort.wgsl), [`sphforces.wgsl`](web/src/shaders/sph/sphforces.wgsl)*

This is where the time goes. In every substep, up to millions of particles each need to know who is near. Comparing all pairs is out of the question, so particles are sorted by grid cell. As $`R`$ is smaller than a cell, all neighbours are in the 3 × 3 × 3 cells around a particle.

![Finding the neighbours](docs/images/sph-neighbours.svg)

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

![One time step of the SPH solver](docs/images/sph-step.svg)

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

![One contract, two solvers](docs/images/solver-interface.svg)

Everything after the solver reads only these buffers:

| Buffer | Meaning | PIC / APIC | SPH |
|---|---|---|---|
| `particles` | position, identity | moved in G2P | moved in `sphpressure.wgsl` |
| `motions` | velocity $`\mathbf{v}`$ and gradient $`\mathbf{C}`$ | from the grid | $`\mathbf{v}`$ directly, the gradient from the grid |
| `cellCounts` | particles per cell | counted in P2G | the same shader |
| `fillLevels` | fill fraction $`\varphi`$ | smoothed count | the same shader |
| `gridVelocity` | face velocities with validity marks | after projection | momentum / mass, no pressure solve |

The gradient could be summed over neighbours. It is read from the grid so that it has the same smoothing as with PIC/APIC. The rules of [section 6.2](#62-birth-where-is-air-trapped) then work unchanged, apart from the factor of 1.4 mentioned there. The first transfer has no gradient to work with and blurs the flow, so it is repeated with the one it found. Without that, crests trap too little air.

Foam needs a few adjustments. Water moved by SPH comes to rest between waves, and nothing tears the foam apart, so with the rules for PIC/APIC it piles up into white sheets:

- the lifetime of foam is halved (`FOAM_LIFE` in `sim.ts`),
- rafts age as fast as loose foam, instead of half as fast (`RAFT_AGEING` in `diffuse.wgsl`),
- next to steep rock every speck keeps its own distance of up to 1.5 cells, or they would line up along the water's edge (`WALL_ROOM`).

### 9.8 What it looks like

All pictures are from one run on High. Half a second before the picture at the top of this section, two streams meet between the rocks and throw up foam and spray:

![Two streams colliding](docs/images/sph-crash.jpg)

Half a second later the foam has gathered along the crest. Close up, it is a patchwork: dense where currents push it together, loose bubbles in between, and clear water in the gaps.

![Close-up of the foam](docs/images/sph-close.jpg)

The moment of the picture at the top, in the other views ([section 2](#2-what-each-view-shows) explains them):

| Particles | Clay | Mesh |
|---|---|---|
| ![Particles view](docs/images/sph-particles.jpg) | ![Clay view](docs/images/sph-clay.jpg) | ![Mesh view](docs/images/sph-mesh.jpg) |

In the particles view, foam (mint to white) lines up along the crests, bubbles (blue) fill the water that has just broken, and droplets (orange) still fall from the rock. The mesh shows how smooth the water below the foam is. The patch on the rock to the left is a puddle that an earlier wave left behind.

### 9.9 Compared

The same moments after a restart, at Medium with default settings:

| | PIC / APIC | SPH |
|---|---|---|
| 6 s, a wave has just broken | ![PIC/APIC after a wave](docs/images/compare-apic-6s.jpg) | ![SPH after a wave](docs/images/compare-sph-6s.jpg) |
| 9 s, the lull that follows | ![PIC/APIC in the lull](docs/images/compare-apic-9s.jpg) | ![SPH in the lull](docs/images/compare-sph-9s.jpg) |

![Both solvers over twelve seconds, measured](docs/images/sph-compare.svg)

While waves arrive, both move the water at a similar speed. Then they part. PIC/APIC keeps moving at about 0.3 m/s and keeps making foam, which currents stretch into streaks and lace. SPH comes to rest, and its foam arrives in bursts and is gone again a few seconds later. Its water is then clearer and darker, because few bubbles are left in it.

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

## 10. Numbers

| Quality | Cell size | Grid | Time step | Pressure sweeps | Liquid particles, at most | Whitewater, at most |
|---|---|---|---|---|---|---|
| Lite | 20 mm | 104 × 87 × 44 | 1/60 s | 18 | 0.45 M | 0.4 M |
| Low | 16 mm | 130 × 109 × 55 | 1/120 s | 22 | 0.8 M | 0.7 M |
| Medium | 12 mm | 173 × 145 × 73 | 1/120 s | 28 | 1.9 M | 1.4 M |
| High | 9.5 mm | 219 × 184 × 93 | 1/240 s | 36 | 3.7 M | 2.0 M |
| Ultra | 8 mm | 260 × 218 × 110 | 1/240 s | 44 | 6.0 M | 2.6 M |

The box measures 2.076 × 1.74 × 0.876 m. Playback at speed 1× runs at half the physical rate, because waves this small look hurried at full speed. All times in this document are simulated time.

**Slow computers and phones.** The page starts with the adaptive solver on Medium. While it runs, [`pace.ts`](web/src/core/pace.ts) watches the frame rate. If the chip cannot keep up, it first shrinks the picture, then accepts 30 pictures per second, and only then slows the water down. If the simulation alone is too much, a blurred picture would not help, so it stays sharp. Lite with the adaptive solver (`?detail=lite`) asks the least of a graphics chip. All this was tested with artificial load, not yet on many real devices.

Measured with PIC/APIC at High and otherwise default settings, at three moments after a restart:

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
* **SPH water is compressible**, by 12 % under 30 cm of water, and thicker than real water. Newer methods such as IISPH and DFSPH ([references](#13-references)) solve for a pressure that keeps the density constant. They allow longer steps, but need several rounds over all neighbours per step.
* **The pressure solve of PIC/APIC stops early**, after a fixed number of sweeps, and the drift correction adds small divergence on purpose. Volume is held in balance, not conserved exactly. Particles are also added and removed in the wave band.
* **Large steps.** At the 6 m/s limit a particle crosses about 2.6 cells per step at High. Most water moves far slower.
* **Trapped particles.** Some liquid particles collect in crevices of the rock and in corners. After 12.6 s, about 12 % of all particles sat in some 640 cells that held more than 100 each. It does not show, but it wastes memory.
* **Whitewater constants are tuned by eye** against footage of real waves. The structure of the model has physical reasons. Its numbers are not measurements.
* **Foam lives on a height map** for cohesion. Under an overhanging crest, foam above and below is counted together.
* **Fine ripples** are a shading effect.

## 12. Where to find it in the code

| Step | File |
|---|---|
| Order of all passes | [`sim/sim.ts`](web/src/sim/sim.ts) |
| Shared parameters, noise, particle layouts, grid lookup | [`shared/common.wgsl`](web/src/shaders/shared/common.wgsl), [`shared/records.wgsl`](web/src/shaders/shared/records.wgsl), [`shared/grid.wgsl`](web/src/shaders/shared/grid.wgsl) |
| Particles to grid | [`solver/p2g.wgsl`](web/src/shaders/solver/p2g.wgsl) |
| Pressure system, solve, projection | [`solver/matrix.wgsl`](web/src/shaders/solver/matrix.wgsl), [`solver/freesurface.wgsl`](web/src/shaders/solver/freesurface.wgsl), [`solver/sor.wgsl`](web/src/shaders/solver/sor.wgsl), [`solver/project.wgsl`](web/src/shaders/solver/project.wgsl) |
| Grid to particles | [`solver/g2p.wgsl`](web/src/shaders/solver/g2p.wgsl), [`solver/gather.wgsl`](web/src/shaders/solver/gather.wgsl) |
| Adaptive solver | [`solver/deep.wgsl`](web/src/shaders/solver/deep.wgsl), [`solver/merge.wgsl`](web/src/shaders/solver/merge.wgsl), [`solver/split.wgsl`](web/src/shaders/solver/split.wgsl), [`solver/coarsen.wgsl`](web/src/shaders/solver/coarsen.wgsl), [`solver/refine.wgsl`](web/src/shaders/solver/refine.wgsl) |
| SPH solver | [`sph/`](web/src/shaders/sph/) |
| Rock openings | [`solver/solidface.wgsl`](web/src/shaders/solver/solidface.wgsl) |
| Waves | [`shared/waves.wgsl`](web/src/shaders/shared/waves.wgsl), [`sim/waves.ts`](web/src/sim/waves.ts) |
| Whitewater: birth | [`whitewater/emit.wgsl`](web/src/shaders/whitewater/emit.wgsl) |
| Whitewater: motion and death | [`whitewater/diffuse.wgsl`](web/src/shaders/whitewater/diffuse.wgsl) |
| Whitewater: rafts and cohesion | [`whitewater/scatter.wgsl`](web/src/shaders/whitewater/scatter.wgsl), [`whitewater/raft.wgsl`](web/src/shaders/whitewater/raft.wgsl), [`whitewater/cohere.wgsl`](web/src/shaders/whitewater/cohere.wgsl) |
| Surface | [`surface/`](web/src/shaders/surface/) |
| Views | [`views/`](web/src/shaders/views/) |
| Keeping up on slow chips | [`core/pace.ts`](web/src/core/pace.ts) |
| Every default value | [`settings.ts`](web/src/settings.ts) |

## 13. References

**Hybrid particle and grid methods**
* F. H. Harlow, J. E. Welch (1965). [Numerical Calculation of Time-Dependent Viscous Incompressible Flow of Fluid with Free Surface](https://doi.org/10.1063/1.1761178). *Physics of Fluids*.
* J. U. Brackbill, H. M. Ruppel (1986). [FLIP: A method for adaptively zoned, particle-in-cell calculations of fluid flows in two dimensions](https://doi.org/10.1016/0021-9991%2886%2990211-1). *Journal of Computational Physics*.
* Y. Zhu, R. Bridson (2005). [Animating Sand as a Fluid](https://doi.org/10.1145/1073204.1073298). *ACM Transactions on Graphics*.
* C. Jiang, C. Schroeder, A. Selle, J. Teran, A. Stomakhin (2015). [The Affine Particle-In-Cell Method](https://doi.org/10.1145/2766996). *ACM Transactions on Graphics*.

**Adaptive particles and faster grids**
* W. Hong, D. H. House, J. Keyser (2008). [Adaptive particles for incompressible fluid simulation](https://doi.org/10.1007/s00371-008-0234-z). *The Visual Computer*.
* R. Ando, N. Thürey, R. Tsuruno (2012). [Preserving Fluid Sheets with Adaptively Sampled Anisotropic Particles](https://doi.org/10.1109/TVCG.2012.87). *IEEE Transactions on Visualization and Computer Graphics*.
* F. Ferstl, R. Ando, C. Wojtan, R. Westermann, N. Thuerey (2016). [Narrow Band FLIP for Liquid Simulations](https://pub.ista.ac.at/group_wojtan/projects/2016_Ferstl_NBFLIP/nbflip.pdf). *Computer Graphics Forum*.
* M. Gao, X. Wang, K. Wu, A. Pradhana, E. Sifakis, C. Yuksel, C. Jiang (2018). [GPU Optimization of Material Point Methods](https://par.nsf.gov/servlets/purl/10088897). *ACM Transactions on Graphics*. Sparse blocks and particle sorting on GPUs.

**Boundaries**
* F. Gibou, R. Fedkiw, L.-T. Cheng, M. Kang (2002). [A Second-Order-Accurate Symmetric Discretization of the Poisson Equation on Irregular Domains](https://doi.org/10.1006/jcph.2001.6977). *Journal of Computational Physics*.
* C. Batty, F. Bertails, R. Bridson (2007). [A Fast Variational Framework for Accurate Solid-Fluid Coupling](https://doi.org/10.1145/1276377.1276502). *ACM Transactions on Graphics*.
* Y. T. Ng, C. Min, F. Gibou (2009). [An efficient fluid–solid coupling algorithm for single-phase flows](https://doi.org/10.1016/j.jcp.2009.08.032). *Journal of Computational Physics*.

**Whitewater and noise**
* S. Worley (1996). [A Cellular Texture Basis Function](https://doi.org/10.1145/237170.237267). *SIGGRAPH*.
* M. Ihmsen, N. Akinci, G. Akinci, M. Teschner (2012). [Unified Spray, Foam and Air Bubbles for Particle-Based Fluids](https://doi.org/10.1007/s00371-012-0697-9). *The Visual Computer*.
* R. Bridson, J. Houriham, M. Nordenstam (2007). [Curl-Noise for Procedural Fluid Flow](https://doi.org/10.1145/1276377.1276435). *ACM Transactions on Graphics*.
* K. Perlin (2002). [Improving Noise](https://doi.org/10.1145/566654.566636). *ACM Transactions on Graphics*.

**SPH**
* S. Clavet, P. Beaudoin, P. Poulin (2005). [Particle-based Viscoelastic Fluid Simulation](https://doi.org/10.1145/1073368.1073400). *Symposium on Computer Animation*. The method used here.
* M. Ihmsen, J. Cornelis, B. Solenthaler, C. Horvath, M. Teschner (2014). [Implicit Incompressible SPH](https://doi.org/10.1109/TVCG.2013.105). *IEEE Transactions on Visualization and Computer Graphics*.
* J. Bender, D. Koschier (2015). [Divergence-Free Smoothed Particle Hydrodynamics](https://doi.org/10.1145/2786784.2786796). *Symposium on Computer Animation*.
* M. Macklin, M. Müller (2013). [Position Based Fluids](https://doi.org/10.1145/2461912.2461984). *ACM Transactions on Graphics*.
* D. Koschier, J. Bender (2017). [Density Maps for Improved SPH Boundary Handling](https://doi.org/10.1145/3099564.3099565). *Symposium on Computer Animation*.
* D. Koschier, J. Bender, B. Solenthaler, M. Teschner (2019). [Smoothed Particle Hydrodynamics Techniques for the Physics Based Simulation of Fluids and Solids](https://doi.org/10.2312/egt.20191035). *Eurographics Tutorials*.

## 14. Credit and license

Intertidal is made by **Yong Su** ([jeantimex](https://github.com/jeantimex)) and released under the [MIT license](LICENSE). You may use, change and share it, also commercially, as long as the copyright notice stays with it.

If it helps your own work, a link back or a citation is very welcome. GitHub shows a ready-made one under *Cite this repository*, from [`CITATION.cff`](CITATION.cff).

**SPH.** The solver follows the method of [Fluid-Sim](https://github.com/SebLague/Fluid-Sim) by Sebastian Lague (MIT license): two densities, looking ahead, and sorting by cell. The walls, the coupling to the grid and the waves were added here.

**WebGPU performance.** Thanks to [Kyle McDonald](https://github.com/kylemcdonald) for suggesting and [demonstrating](https://github.com/kylemcdonald/Intertidal/tree/fast-ultra) how to write the water surface directly to a 3D texture. This saves GPU memory and speeds up surface reconstruction on supported devices.

**Inspiration.** The idea for this project came from a water simulation by [@tuzuminami](https://x.com/tuzuminami), shared in [this post](https://x.com/tuzuminami/status/2136673791803543788). Thank you!
