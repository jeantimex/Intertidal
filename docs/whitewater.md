# Spray, foam and bubbles

[Intertidal](../README.md) · [All chapters](README.md) · [Notation](README.md#notation)

## 6. Whitewater: spray, foam and bubbles

The liquid solver knows nothing about air. Yet what people recognise as "real water" is mostly air: droplets thrown up, a white sheet left behind by a breaking wave, a milky cloud below it. These are three states of the same thing, and are simulated as one kind of particle.

![Foam in Cove](images/foam-close.jpg)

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

![Life of a whitewater particle](images/whitewater-lifecycle.svg)

A particle has a position, a velocity, a random identity, a **kind** and an amount of **life** left. The kind is not fixed. It is worked out again at each update, from the fill fraction where the particle is:

```text
buried ← φ(x) ≥ 0.80,  or φ(x) > 0.55 and φ(two cells above) > 0.6
air    ← φ(x) < 0.10,  and, if it was not spray already:
                       φ(x) < 0.05 and φ(1.4 cells below) < 0.05
kind   ← spray if air,  else bubble if buried,  else foam
```

The extra condition for *air* is hysteresis. Foam rides just at the edge of the water, where $`\varphi`$ is small, and without it would flicker between foam and spray.

### 6.2 Birth: where is air trapped?

*[`emit.wgsl`](../web/src/shaders/whitewater/emit.wgsl)*

Each liquid particle asks in each step whether it should release whitewater. It only may if it is **near open air**:

* its cell is neither empty nor full, $`0.06 \le \varphi \le 0.93`$, and
* at least one of the cells two steps up or two steps to the side has $`\varphi \le 0.4`$.

Water only takes in air when its surface breaks. That happens in two ways, and both need speed:

![When water traps air: swaying, slamming and tumbling](images/foam-birth-anim.svg)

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

![How the birth rate is found](images/emission.svg)

This is what it does to the first wave after a restart. The water is calm at first, and foam appears where it hits the rock and where the crest breaks:

![The first wave hits the rock](images/foam-birth.jpg)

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

**Foam from the open sea.** Inside the wave band of [section 5](waves.md#5-making-waves) the rule above is switched off. There a second, much simpler source lets foam drift in from outside the box, in a lacy pattern made from noise. With small waves it also lays down some old foam: threads along the borders of slowly wandering cells about 10 cm wide (Worley 1996), and small islands, 1 to 3 cm wide, in the open holes between them ([`threads.wgsl`](../web/src/shaders/whitewater/threads.wgsl)). The smaller the waves, the fewer places have any, and without waves both sources are shut. Foam is what waves leave behind.

In the lighthouse scene foam gathers in fine threads instead of rafts. [Its own page](lighthouse.md) explains how, and which settings shape them.

**Storage.** New particles go into a ring buffer and replace the oldest. There is no list of free slots to manage.

### 6.3 Spray

*[`diffuse.wgsl`](../web/src/shaders/whitewater/diffuse.wgsl), [`emit.wgsl`](../web/src/shaders/whitewater/emit.wgsl), [`drift.wgsl`](../web/src/shaders/whitewater/drift.wgsl), [`droplet.wgsl`](../web/src/shaders/whitewater/droplet.wgsl)*

![Spray in front of the rock](images/spray-particles.jpg)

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

![Foam gathers into rafts, large bubbles grow and burst](images/foam-rafts-anim.svg)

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

**Cohesion.** *[`raft.wgsl`](../web/src/shaders/whitewater/raft.wgsl), [`cohere.wgsl`](../web/src/shaders/whitewater/cohere.wgsl)*
Real foam is held together by surface tension, and bubbles that are squeezed push back. Doing this between two million particles would need a neighbour search. Instead foam is counted on a flat grid of 6 mm cells, seen from above, and blurred a little. That gives the **cover** $`r`$, where 1 is one closed layer. Foam then slides down the slope of a potential:

```math
U = 9\times10^{-4}\,\big(\min(r,\,3) - 0.55\big)^2 \;-\; 1.2\times10^{-3}\;\ln\!\big(G_\sigma * \min(r,\,1.6) + 0.02\big)
```

$`G_\sigma`$ is a Gaussian blur with $`\sigma = 36`$ mm, and $`U`$ is in m²/s.

![Foam cohesion](images/foam-cohesion.svg)

The first term is *contact*. Bubbles that touch hold on to each other, so up to about half a layer the potential falls and specks close up. Beyond that it rises and pushes crowds apart. Between the two, foam separates into rafts of about one layer with open water around them, much as oil and water part, and the rafts get round, crisp edges.

The second term gathers foam over a wider range: every speck drifts towards the centre of the foam within about 10 cm. For a Gaussian neighbourhood of density $`\rho`$ that centre lies at a distance of $`\sigma^2\,\nabla \ln(G_\sigma * \rho)`$, so no neighbour search is needed. Because of the logarithm only *relative* differences count, and sparse specks gather as readily as dense foam. Waves keep tearing the rafts apart, and the result is a net. On a calm sea nothing tears them, and with this potential every net would shrink to round blobs.

So as the waves get smaller, $`U`$ is blended into another potential. The pull is 65 % weaker in it, crowding pushes much more softly, and foam is drawn towards the middle of the nearest thread or island ([`threads.wgsl`](../web/src/shaders/whitewater/threads.wgsl)). Pull and push balance in a rounded ridge: foam is thickest along the middle of a thread and thins out towards its edges.

In a wide, even area the balance tips at $`r \approx 1.1`$. The speed from both terms is limited to 0.32 m/s. Try the *Cohesion* slider.

**Jitter.** A small random walk. Its steps shrink with $`\sqrt{\Delta t}`$, so it spreads foam equally at any time step. In loose foam its diffusion coefficient is about $`2.5\times10^{-6}`$ m²/s.

**Elbow room.** [The contact map](../web/src/shaders/whitewater/claim.wgsl) keeps the largest visible cap in each 2 mm cell. [The packing shader](../web/src/shaders/whitewater/packing.wgsl) searches nearby cells for overlaps, including a small gap for the wall. It ignores caps on another wave more than 2 cm above or below. Two particles share the way by their masses, which grow with the cube of the radius $`\rho`$:

```math
\Delta\mathbf{x}_i \propto \sum_j \frac{\mathbf{x}_i - \mathbf{x}_j}{|\mathbf{x}_i - \mathbf{x}_j|}\;\max\!\big(\rho_i + \rho_j - |\mathbf{x}_i - \mathbf{x}_j|,\,0\big)\;\frac{\rho_j^3}{\rho_i^3 + \rho_j^3}
```

So a large bubble hardly moves, and the fine ones arrange themselves in a ring around it. This is what packs foam into an even, closed sheet.

**Growth by compression.** New foam starts fine. Where the layer is dense enough, a speck can form a small cap if it has room. Each cap checks how much foam surrounds it on four sides. Thick foam supports larger caps. Two approaching caps that select each other can merge under compression. The survivor inherits their combined volume and the other particle returns to fine foam. Six bits store the square root of the relative radius, giving small bubbles finer size steps. Churning water and thin edges increase the chance of rupture.

**Rafts are calmer.** Where foam is dense it acts like a skin. With $`H = S(0.10,\,0.9;\,r)`$, swirl is reduced by up to 60 % and jitter by up to 90 %.

### 6.6 How foam disappears

![How long foam lasts](images/foam-lifetime.svg)

Life is a stock that is used up at a rate that depends on the state:

| State | Life used per second | What it stands for |
|---|---|---|
| Bubble under water | 0.12 | Air cannot escape there |
| Large drop in the air | 0.3 | |
| Foam in a dense raft | 0.95 | Water drains out slowly |
| Loose foam | 1.9 | A thin film tears |
| Every layer on top of the first | + 1.8 | What lies on top drains first |

Between raft and loose, the rate is blended with $`H`$. This creates a useful feedback. Where a sheet gets thin, $`r`$ falls, foam there dies faster, and the hole grows. Sheets therefore **tear into holes and threads** and do not simply fade, which is how real foam ends. The last row keeps rafts close to a single layer, thin enough for light to pass. On a calm sea it is up to 80 % smaller, so that foam can pile up along the middle of the threads.

A cap that drifts into thinner foam shrinks toward the size its surroundings can support.

### 6.7 The whole step

```text
emit        each liquid particle near air: work out Ω, R, D, F → release large drops, foam and fine spray
drift       each fine droplet: fall, or end at rock or water
scatter     count foam per 6 mm cell, bubbles per 2h cell
raft        blur the foam count → cover r
cohere      blur widely → potential U
move        for each whitewater particle:
                kind ← spray, foam or bubble, from φ
                move as in 6.3, 6.4 or 6.5
                foam: burst more caps in churning water and thin foam
                life ← life − rate · Δt
                push out of rock; drop it if it left the box
claim       record the largest cap in each 2 mm cell
pack        seed new caps, separate overlaps and select merging neighbours
merge       combine mutually selected pairs
volume      bubble count → 3D texture, for milky water
```

Foam and bubbles change slowly, so half of them get the full update in one step and the other half in the next. In between they drift with their last velocity.

---

[Previous · Incoming waves](waves.md) | [Contents](README.md) | [Next · Rendering the water and foam](rendering.md)
