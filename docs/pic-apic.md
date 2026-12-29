# Liquid on a grid

[Intertidal](../README.md) · [All chapters](README.md) · [Notation](README.md#notation)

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

SPH shares the first two steps but has no projection. It lets water be compressed a little and pushes back, like a stiff spring ([section 9](sph.md#9-a-second-solver-sph)).

## 4. Liquid solver: PIC and APIC

> **Solver 1 of 2.** Everything in this section is specific to PIC/APIC (`?solver=apic`). The page starts with its adaptive variant, which differs only in what [section 4.9](#49-adaptive-fewer-particles-in-the-deep) describes. Sections 5 to 8 apply to both. The other solver is SPH, in [section 9](sph.md#9-a-second-solver-sph).

One step, in a closed box of 12 cells:

![One step of PIC and APIC, animated](images/pic-apic-3d.svg)

*The velocities and pressures are computed, not drawn by hand. To keep the picture readable, there are 3 particles per cell instead of 8, and each sends its velocity to the nearest face of each direction instead of the nearest eight.*

### 4.1 The grid

![Where velocities live, and the weights of one particle](images/staggered-grid.svg)

The grid is **staggered** (a MAC grid, Harlow and Welch 1965). Pressure sits in the middle of a cell. Each velocity component sits on the faces it flows through. With this layout the divergence of a cell is just what leaves minus what enters, with no averaging, and checkerboard pressure patterns cannot hide.

A particle talks to the 8 nearest faces of each component with trilinear weights. For a face at $`\mathbf{x}_i`$:

```math
w_{ip} = \prod_{a \in \{x,y,z\}} \left(1 - \frac{|x_{i,a} - x_{p,a}|}{h}\right)
```

Water starts with **8 particles per cell**. Every liquid particle has the same mass.

### 4.2 PIC or APIC: what a particle remembers

![PIC and APIC compared](images/pic-apic.svg)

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
| ![PIC](images/solver-pic.jpg) | ![APIC](images/view-beauty.jpg) |

Both runs use Medium and the same wave schedule. At 3.55 simulated seconds, the PIC run has lost more of the small swirls and produces less foam than APIC.

### 4.3 Particles to grid on a GPU

*[`p2g.wgsl`](../web/src/shaders/solver/p2g.wgsl), [`sort.wgsl`](../web/src/shaders/solver/sort.wgsl)*

Three million particles each add to 24 faces, and many write to the same face at once. Two ideas make this fast and repeatable.

**Integers.** Weights and momenta are multiplied by 65 536 and added with integer atomics. Integer sums do not depend on order, so the result is the same however the GPU schedules its work.

**A window in fast memory.** Every 12 steps a counting sort puts particles in memory by 4 × 4 × 4 cell block. The 256 particles of a workgroup are then neighbours in space too. They add into a private 8³ window in workgroup memory, which is written to the grid once at the end:

![Local window](images/local-window.svg)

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

*[`fill.wgsl`](../web/src/shaders/solver/fill.wgsl)*

Almost everything that follows needs to know *how full* a cell is. The particle count is noisy, so it is smoothed with a [1 2 1] filter along each axis:

```math
\varphi = G_{121} * \left[\min\!\left(\frac{n}{8},\,2\right) + \begin{cases}\tfrac12(1-o) & o < \tfrac12\\ 0 & \text{else}\end{cases}\right]
```

$`n`$ is the number of particles in the cell and $`o`$ the share of its volume that is not rock. In cells that are mostly rock, the second term counts half of the buried volume as water, or the wall itself would look like an open surface. The water surface is where $`\varphi = 0.5`$.

### 4.5 Forces

*[`gridupdate.wgsl`](../web/src/shaders/solver/gridupdate.wgsl)*

Momentum is divided by mass, and gravity (9.81 m/s²) is added to the vertical faces. Incoming waves are imposed near two sides of the box ([section 5](waves.md#5-making-waves)). Stirring with the mouse pulls velocities towards the pointer's. When *Wave size* is set below 1, velocities are also damped, by up to 3 per second at 0, so that the sea comes to rest.

### 4.6 Pressure

*[`matrix.wgsl`](../web/src/shaders/solver/matrix.wgsl), [`freesurface.wgsl`](../web/src/shaders/solver/freesurface.wgsl), [`sor.wgsl`](../web/src/shaders/solver/sor.wgsl), [`project.wgsl`](../web/src/shaders/solver/project.wgsl)*

The pressure must cancel the divergence of the velocity. To keep constants out of the way, the solver works with $`q = p\,\Delta t/(\rho h)`$, which has the unit of a velocity. A cell counts as liquid if it holds at least one particle or if $`\varphi > 0.85`$. For a liquid cell $`c`$ with neighbours $`n`$ across faces $`f`$:

```math
\sum_{f} A_f\,\frac{q_c - q_n}{\theta_f} \;=\; -\sum_{f} A_f\, u_f\,s_f \;+\; b_c
```

$`s_f`$ is $`+1`$ on the upper and $`-1`$ on the lower faces. The three extra ingredients are what separate good water from boxy water.

![Partly open rock faces and the free surface](images/boundaries.svg)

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

![Red-black ordering](images/red-black.svg)

Active cells are first packed into lists, red and black. Most cells have open faces and water on all sides. Their coefficients are all the same, so two numbers are enough for them; only the others store all nine. Of 3.7 million cells at High, about 320 000 take part, and the solver visits only those. The number of sweeps is fixed, 36 at High. What remains is 3 to 5 % of the right-hand side ([section 10](implementation.md#10-numbers)); the warm start and the drift correction keep that from building up.

**Projection.** Finally the gradient is subtracted, on every face with liquid on at least one side:

```math
u_f \leftarrow u_f - \frac{q_{\text{upper}} - q_{\text{lower}}}{\theta_f}
```

*Upper* and *lower* are the cells on either side of the face along its axis. Faces that are closed by rock are set to zero. On the sides of the box the velocity is kept as it was imposed.

### 4.7 Grid to particles, and moving

*[`g2p.wgsl`](../web/src/shaders/solver/g2p.wgsl), [`gather.wgsl`](../web/src/shaders/solver/gather.wgsl)*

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

Most of the box is air or rock. After P2G, the tiles of 4 × 4 × 8 cells near water are listed ([`tiles.wgsl`](../web/src/shaders/solver/tiles.wgsl)), and the grid passes from *fill* to *project* visit only those, about a quarter of the grid.

### 4.9 Adaptive: fewer particles in the deep

*[`merge.wgsl`](../web/src/shaders/solver/merge.wgsl), [`split.wgsl`](../web/src/shaders/solver/split.wgsl), [`coarsen.wgsl`](../web/src/shaders/solver/coarsen.wgsl), [`refine.wgsl`](../web/src/shaders/solver/refine.wgsl), the default*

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

[Previous · The simulation and its five views](overview.md) | [Contents](README.md) | [Next · Incoming waves](waves.md)
