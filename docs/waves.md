# Incoming waves

[Intertidal](../README.md) · [All chapters](README.md) · [Notation](README.md#notation)

## 5. Making waves

*[`waves.wgsl`](../web/src/shaders/shared/waves.wgsl), [`waves.ts`](../web/src/sim/waves.ts)*

![Shape of a surge, and where it is imposed](images/waves.svg)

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

Seven surges, with amplitudes from 24 to 66 mm, repeat every 9.4 s with small variations. All wave heights are then multiplied by 1.25, because the grid damps waves (by 1.6 with SPH, see [section 9.9](sph.md#99-compared)). A very weak current, steered by the mean water level in the inlet, makes up for lost or gained water.

---

[Previous · Liquid on a grid](pic-apic.md) | [Contents](README.md) | [Next · Spray, foam and bubbles](whitewater.md)
