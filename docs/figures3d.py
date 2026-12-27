"""Draws the animated 3D diagrams of the README (docs/images/*-3d.svg).

An SVG in a README cannot run scripts, but it can play animations. So everything is worked out here, projected from 3D
to the picture for a number of moments, and written into the file as key frames. The motion is not drawn by hand: each
diagram runs a small version of the solver it explains, with the formulas and constants of the shaders.

Run: python docs/figures3d.py    (needs numpy)
"""

import math
import os

import numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'images')
BG, CARD, LINE, INK, DIM = '#10181d', '#18242b', '#34454f', '#e8eff2', '#9fb0b8'
BLUE, ORANGE, AQUA = '#338ced', '#e76624', '#00a888'
FONT = "font-family=\"'Segoe UI',system-ui,-apple-system,'Helvetica Neue',Arial,sans-serif\""

# Constants of the SPH shaders (sphkernel.wgsl, sphpressure.wgsl). Lengths are in cells.
REACH = 0.8575
VOLUME = 0.125 / REACH**3
REST_SUM = 1.06
NEAR_STIFFNESS = 0.0075
PULL = 0.05


def short(value):
    """A coordinate with one decimal, in as few characters as possible."""
    return f'{value:.1f}'.removesuffix('.0')


def ease(a, b, t):
    """Smooth ramp from 0 at `a` to 1 at `b`."""
    x = min(max((t - a) / (b - a), 0), 1)
    return x * x * (3 - 2 * x)


def window(a, b, t, soft=0.02):
    """1 between a and b, with soft edges."""
    return ease(a - soft, a + soft, t) * (1 - ease(b - soft, b + soft, t))


class Camera:
    """Looks at `target` from slightly above, and swings gently from side to side once per loop."""

    def __init__(self, target, scale, centre, yaw=0.6, swing=0.3, pitch=0.42, distance=14):
        self.target, self.scale, self.centre = np.array(target, float), scale, centre
        self.yaw, self.swing, self.pitch, self.distance = yaw, swing, pitch, distance

    def __call__(self, points, t):
        """Picture coordinates (x, y) of 3D points at time t (0 to 1)."""
        yaw = self.yaw + self.swing * math.sin(2 * math.pi * t)
        p = np.asarray(points, float).reshape(-1, 3) - self.target
        x = p[:, 0] * math.cos(yaw) - p[:, 1] * math.sin(yaw)
        depth = p[:, 0] * math.sin(yaw) + p[:, 1] * math.cos(yaw)
        y = p[:, 2] * math.cos(self.pitch) + depth * math.sin(self.pitch)
        depth = depth * math.cos(self.pitch) - p[:, 2] * math.sin(self.pitch)
        zoom = self.scale * self.distance / (self.distance + depth)
        return np.stack([self.centre[0] + x * zoom, self.centre[1] - y * zoom], 1)


class Scene:
    """An animated picture. Every drawing function gets a function of time and is sampled at `frames` moments."""

    def __init__(self, name, w, h, title, seconds, frames, still):
        self.name, self.w, self.h, self.title, self.seconds = name, w, h, title, seconds
        self.times = [i / frames for i in range(frames + 1)]
        self.still = round(still * frames)  # the moment that viewers without animation show
        self.parts = []

    def add(self, text):
        self.parts.append(text)

    def text(self, x, y, s, size=15, fill=INK, anchor='start', weight=400, extra='', inner=''):
        self.add(
            f'<text x="{x:g}" y="{y:g}" font-size="{size}" fill="{fill}" text-anchor="{anchor}" '
            f'font-weight="{weight}" {extra}>{s}{inner}</text>'
        )

    def animate(self, attribute, values):
        """The animation of one attribute, or nothing if it never changes."""
        if len(set(values)) == 1:
            return ''
        return (
            f'<animate attributeName="{attribute}" dur="{self.seconds}s" repeatCount="indefinite" '
            f'values="{";".join(values)}"/>'
        )

    def shape(self, path, attributes, opacity=None):
        """A path whose outline (and opacity) are functions of time. The outline must keep its number of points."""
        paths = [path(t) for t in self.times]
        inner = self.animate('d', paths)
        if opacity:
            values = [f'{opacity(t):.2f}'.rstrip('0').rstrip('.') for t in self.times]
            inner += self.animate('opacity', values)
            attributes += f' opacity="{values[self.still]}"'
        self.add(f'<path d="{paths[self.still]}" fill="none" {attributes}>{inner}</path>')

    def lines(self, camera, segments, colour, width, opacity=None, extra=''):
        """`segments(t)` gives an array of pairs of 3D points."""

        def path(t):
            p = camera(segments(t), t).reshape(-1, 4)
            return ''.join(f'M{short(a)},{short(b)}L{short(c)},{short(d)}' for a, b, c, d in p)

        self.shape(path, f'stroke="{colour}" stroke-width="{width}" stroke-linecap="round" {extra}', opacity)

    def dots(self, camera, points, colour, diameter, opacity=None):
        """Many dots in one path: each is a line of no length with round ends."""

        def path(t):
            return ''.join(f'M{short(x)},{short(y)}h0' for x, y in camera(points(t), t))

        self.shape(path, f'stroke="{colour}" stroke-width="{diameter}" stroke-linecap="round"', opacity)

    def arrows(self, camera, starts, vectors, colour, width, opacity=None, head=8):
        """Arrows from `starts(t)` along `vectors(t)`. The heads are drawn flat and shrink with short arrows."""

        def path(t):
            start = np.asarray(starts(t), float)
            a, b = camera(start, t), camera(start + vectors(t), t)
            out = []
            for (x1, y1), (x2, y2) in zip(a, b):
                length = math.hypot(x2 - x1, y2 - y1)
                h = min(head, length * 0.45)
                ux, uy = ((x2 - x1) / length, (y2 - y1) / length) if length > 1e-6 else (1, 0)
                bx, by, sx, sy = x2 - ux * h, y2 - uy * h, -uy * h * 0.55, ux * h * 0.55
                out.append('M{},{}L{},{}M{},{}L{},{}L{},{}'.format(*map(short, (x1, y1, x2, y2, bx + sx, by + sy, x2, y2, bx - sx, by - sy))))
            return ''.join(out)

        self.shape(path, f'stroke="{colour}" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round"', opacity)

    def legend(self, rows):
        for i, (colour, text) in enumerate(rows):
            self.add(f'<circle cx="30" cy="{32 + i * 22}" r="5.5" fill="{colour}"/>')
            self.text(44, 36.5 + i * 22, text, 13, DIM)

    def stages(self, y, stages):
        """The row of captions. Each is lit while its part of the loop plays. `stages`: start, end, title, lines."""
        width = (self.w - 40 - 12 * (len(stages) - 1)) / len(stages)
        for i, (start, end, title, colour, rows) in enumerate(stages):
            x = 20 + i * (width + 12)
            on = [f'{window(start, end, t, 0.012):.2f}' for t in self.times]
            self.add(f'<rect x="{x:.1f}" y="{y}" width="{width:.1f}" height="84" rx="10" fill="{CARD}" stroke="{LINE}"/>')
            self.add(
                f'<rect x="{x:.1f}" y="{y}" width="{width:.1f}" height="84" rx="10" fill="{colour}" fill-opacity=".16" '
                f'stroke="{colour}" stroke-width="2" opacity="{on[self.still]}">{self.animate("opacity", on)}</rect>'
            )
            self.text(round(x + 14, 1), y + 26, f'{i + 1}. {title}', 15, weight=600)
            for k, row in enumerate(rows):
                self.text(round(x + 14, 1), y + 47 + k * 18, row, 12.5, DIM)

    def save(self):
        path = os.path.join(OUT, self.name + '.svg')
        with open(path, 'w', encoding='utf8', newline='\n') as f:
            f.write(
                f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {self.w} {self.h}" width="{self.w}" '
                f'height="{self.h}" role="img" aria-label="{self.title}" {FONT}>\n<title>{self.title}</title>\n'
                f'<rect width="{self.w}" height="{self.h}" rx="14" fill="{BG}"/>\n' + '\n'.join(self.parts) + '\n</svg>\n'
            )
        print(f'{self.name}: {os.path.getsize(path) / 1000:.0f} kB')


def box_edges(size):
    """The twelve edges of a box with one corner at the origin."""
    x, y, z = size
    corners = [(i * x, j * y, k * z) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
    return np.array([(a, b) for a in corners for b in corners if a < b and sum(p != q for p, q in zip(a, b)) == 1], float)


def grid_edges(n):
    """All lines of a grid of n cells of size 1."""
    out = []
    for axis in range(3):
        a, b = [i for i in range(3) if i != axis]
        for i in range(n[a] + 1):
            for j in range(n[b] + 1):
                start, end = np.zeros(3), np.zeros(3)
                start[a] = end[a] = i
                start[b] = end[b] = j
                end[axis] = n[axis]
                out.append((start, end))
    return np.array(out)


# ---- A small PIC/APIC solver ----------------------------------------------------------------------------------------


class Apic:
    """Liquid in a closed box of n cells of edge h. Air has no pressure. Follows section 4 of the README, but takes the
    whole cell as water or air, and solves for the pressure exactly."""

    def __init__(self, n, h, positions, velocities):
        self.n, self.h, self.x, self.v = np.array(n), h, positions, velocities
        self.C = np.zeros((len(positions), 3, 3))

    def stencil(self, axis):
        """The eight faces around every particle: index, weight, slope of the weight, way to the face, and if it exists."""
        size = self.n + np.eye(3, dtype=int)[axis]
        offset = np.full(3, 0.5)
        offset[axis] = 0
        p = self.x / self.h - offset
        base = np.floor(p).astype(int)
        for corner in np.ndindex(2, 2, 2):
            index = base + corner
            weight = np.prod(1 - np.abs(p - index), axis=1)
            slope = np.stack(
                [
                    np.where(corner[a], 1, -1) * np.prod([1 - np.abs(p - index)[:, b] for b in range(3) if b != a], axis=0)
                    for a in range(3)
                ],
                1,
            )
            inside = np.all((index >= 0) & (index < size), axis=1)
            yield np.clip(index, 0, size - 1), np.where(inside, weight, 0), slope, (index - p) * self.h, inside

    def to_grid(self):
        self.u, self.known = [], []
        for axis in range(3):
            size = self.n + np.eye(3, dtype=int)[axis]
            mass, momentum = np.zeros(size), np.zeros(size)
            for index, weight, _, way, _ in self.stencil(axis):
                np.add.at(mass, tuple(index.T), weight)
                np.add.at(momentum, tuple(index.T), weight * (self.v[:, axis] + np.sum(self.C[:, axis] * way, 1)))
            self.u.append(np.where(mass > 1e-9, momentum / np.maximum(mass, 1e-9), 0))
            self.known.append(mass > 1e-9)
        self.count = np.zeros(self.n)
        np.add.at(self.count, tuple(np.clip((self.x / self.h).astype(int), 0, self.n - 1).T), 1)

    def project(self, dt, gravity=0.0):
        """Remove the divergence. Returns the pressure in every cell, in units of a velocity."""
        self.u[2] = np.where(self.known[2], self.u[2] - gravity * dt, 0)
        for axis in range(3):  # nothing flows through the walls
            for side in (0, -1):
                self.u[axis][(slice(None),) * axis + (side,)] = 0
                self.known[axis][(slice(None),) * axis + (side,)] = True
        liquid = np.argwhere(self.count > 0)
        number = -np.ones(self.n, int)
        number[tuple(liquid.T)] = range(len(liquid))
        A, b = np.zeros((len(liquid),) * 2), np.zeros(len(liquid))
        for row, cell in enumerate(liquid):
            enclosed = True
            for axis in range(3):
                for side in (0, 1):
                    face = cell.copy()
                    face[axis] += side
                    if face[axis] in (0, self.n[axis]):
                        continue
                    b[row] += self.u[axis][tuple(face)] * (1 - 2 * side)
                    A[row, row] += 1
                    other = cell.copy()
                    other[axis] += 2 * side - 1
                    if number[tuple(other)] >= 0:
                        A[row, number[tuple(other)]] -= 1
                    else:
                        enclosed = False
            if enclosed and gravity:  # drift correction, as in matrix.wgsl
                b[row] += np.clip(0.35 * (self.count[tuple(cell)] / 8 - 1), -0.03, 0.2) * self.h / dt
        q = np.zeros(self.n)
        q[tuple(liquid.T)] = np.linalg.lstsq(A, b, rcond=None)[0]
        for axis in range(3):
            inner = (slice(None),) * axis + (slice(1, -1),)
            step = np.diff(q, axis=axis)
            wet = np.zeros(self.n, bool)
            wet[tuple(liquid.T)] = True
            low = np.take(wet, range(self.n[axis] - 1), axis)
            high = np.take(wet, range(1, self.n[axis]), axis)
            self.u[axis][inner] -= np.where(low | high, step, 0)
            self.known[axis][inner] &= low | high
        return q

    def to_particles(self):
        for axis in range(3):
            total, value, gradient = 0, 0, 0
            parts = list(self.stencil(axis))
            for index, weight, _, _, _ in parts:
                w = weight * self.known[axis][tuple(index.T)]
                total, value = total + w, value + w * self.u[axis][tuple(index.T)]
            mean = value / np.maximum(total, 1e-9)
            for index, _, slope, _, inside in parts:  # unknown faces take the mean of the others, as in gather.wgsl
                known = self.known[axis][tuple(index.T)] & inside
                gradient = gradient + slope * np.where(known, self.u[axis][tuple(index.T)], mean)[:, None] / self.h
            has = total > 1e-6
            self.v[:, axis] = np.where(has, mean, self.v[:, axis])
            self.C[:, axis] = np.where(has[:, None], gradient, 0)

    def move(self, dt):
        self.x = np.clip(self.x + self.v * dt, 0.02 * self.h, (self.n - 0.02) * self.h)


# ---- A small SPH solver ---------------------------------------------------------------------------------------------


class Sph:
    """Double density relaxation as in shaders/sph, in a box of n cells of edge h, or in free space if n is None."""

    def __init__(self, n, h, positions, sound=5.0, viscosity=3.0):
        self.n, self.h, self.x, self.v = n, h, positions, np.zeros_like(positions)
        self.sound, self.viscosity = sound, viscosity

    def neighbours(self, x):
        offset = (x[:, None] - x[None]) / (REACH * self.h)
        return offset, np.linalg.norm(offset, axis=2)

    def walls(self, x):
        """Distance to each wall relative to the reach, with its normal. The box is open at the top."""
        if self.n is None:
            return
        for axis in range(3):
            for sign in (1, -1):
                if axis == 2 and sign < 0:
                    continue
                gap = x[:, axis] if sign > 0 else self.n[axis] * self.h - x[:, axis]
                yield np.clip(gap / (REACH * self.h), 0, 1), np.eye(3)[axis] * sign

    def densities(self, x):
        _, q = self.neighbours(x)
        k = np.clip(1 - q, 0, None)
        far = np.sum(2.3873 * VOLUME / REST_SUM * k**2, 1)
        near = np.sum(4.7746 * VOLUME * k**3, 1)
        for w, _ in self.walls(x):
            far = far + 15 * (1 / 30 - w / 12 + w**3 * (1 / 6 - w / 6 + w * w / 20))
            near = near + 30 * (1 / 60 - w / 20 + w**3 * (1 / 6 - w / 4 + w * w * (0.15 - w / 30)))
        return far, near

    def pressures(self, far, near):
        excess = far - 1
        return self.sound**2 * np.maximum(excess, excess * PULL), self.sound**2 * NEAR_STIFFNESS * near

    def push(self, x):
        """Acceleration of every particle, from its neighbours and the walls."""
        offset, q = self.neighbours(x)
        far, near = self.densities(x)
        p, pn = self.pressures(far, near)
        k = np.clip(1 - q, 0, None)
        slopes = (
            0.5 * (p[:, None] + p[None]) / np.maximum(far, 0.05)[None] * VOLUME * 4.7746 / REST_SUM * k
            + 0.5 * (pn[:, None] + pn[None]) / np.maximum(near, 0.05)[None] * VOLUME * 14.3239 * k**2
        )
        total = np.sum(offset / np.maximum(q, 1e-4)[..., None] * slopes[..., None], 1)
        for w, normal in self.walls(x):
            s1 = 15 * (1 / 12 - w * w * (0.5 - w * 2 / 3 + w * w / 4))
            s2 = 30 * (0.05 - w * w * (0.5 - w + w * w * 0.75 - w**3 * 0.2))
            touching = w < 1
            size = np.maximum(p, 0) / np.maximum(far, 0.05) * s1 + pn / np.maximum(near, 0.05) * s2
            total = total + (size * touching)[:, None] * normal
        return total / (REACH * self.h) / np.maximum(far, 0.05)[:, None]

    def step(self, dt, gravity=0.0, damping=0.0):
        self.v[:, 2] -= gravity * dt
        ahead = self.x + 1.5 * dt * self.v
        _, q = self.neighbours(ahead)
        weight = np.clip(1 - q * q, 0, None) ** 3 * 1.5667 * VOLUME
        drag = weight @ self.v - weight.sum(1)[:, None] * self.v
        kick = self.push(ahead) * dt
        kick *= np.minimum(1, 1 / np.maximum(np.linalg.norm(kick, axis=1), 1e-6))[:, None]
        self.v = (self.v + kick + drag * min(self.viscosity * dt, 0.5)) * (1 - damping)
        self.x = self.x + self.v * dt
        if self.n is not None:
            low, high = 0.05 * self.h, (np.array(self.n) - 0.05) * self.h
            self.v[(self.x < low) & (self.v < 0)] = 0
            self.v[(self.x > high) & (self.v > 0)] = 0
            self.x = np.clip(self.x, low, high)


# ---- The diagrams ---------------------------------------------------------------------------------------------------


def apic_step():
    """One step of PIC/APIC in a closed box of 3 x 2 x 2 cells."""
    n = np.array([3, 2, 2])
    rng = np.random.default_rng(11)
    cells = np.array(list(np.ndindex(*n)), float)
    start = np.concatenate([cells + 0.5 + rng.uniform(-0.36, 0.36, (12, 3)) for _ in range(3)])
    middle = start - n / 2
    # A flow that turns around in the box, plus one that squeezes the water together in the middle.
    velocity = np.stack([middle[:, 2] * 0.55 - middle[:, 0] * 0.32, rng.uniform(-0.1, 0.1, 36), -middle[:, 0] * 0.42], 1)
    sim = Apic(n, 1.0, start.copy(), velocity.copy())
    sim.to_grid()
    faces, before, after = [], [], []
    for axis in range(3):
        for index in np.ndindex(*sim.u[axis].shape):
            if 0 < index[axis] < n[axis]:
                place = np.array(index) + 0.5
                place[axis] -= 0.5
                faces.append((axis, index, place))
    before = np.array([np.eye(3)[a] * sim.u[a][i] for a, i, _ in faces])
    pressure = sim.project(1.0)
    after = np.array([np.eye(3)[a] * sim.u[a][i] for a, i, _ in faces])
    places = np.array([p for _, _, p in faces])
    sim.to_particles()
    old, new = velocity, sim.v.copy()

    s = Scene('pic-apic-3d', 960, 540, 'One step of PIC and APIC in 3D, animated', 16, 72, 0.44)
    camera = Camera(n / 2, 112, (500, 214))
    # Where in the loop each stage starts and ends
    s1, s2, s3, s4, end = 0.02, 0.27, 0.50, 0.73, 0.96
    s.lines(camera, lambda t: grid_edges(n), LINE, 1.3)
    alive = lambda t: ease(0, 0.03, t) * (1 - ease(end, 1, t))

    # Messengers from each particle to the nearest face of every kind that is not a wall, and back
    links = []
    for i, x in enumerate(start):
        for axis in range(3):
            own = [k for k, (a, _, _) in enumerate(faces) if a == axis]
            k = min(own, key=lambda k: np.linalg.norm(places[k] - x))
            if np.linalg.norm(places[k] - x) < 0.8:
                links.append((i, k))
    who, where = np.array(links).T
    delay = rng.uniform(0, 0.05, len(links))[:, None]
    flight = lambda t, a, b: np.array([ease(a + d, b - 0.05 + d, t) for d in delay[:, 0]])[:, None]

    # Pressure: orange where water has to leave a cell, blue where it has to come in
    centres = cells + 0.5
    values = np.array([pressure[tuple(c.astype(int))] for c in cells])
    values -= values.mean()
    for sign, colour in ((1, ORANGE), (-1, BLUE)):
        for c, v in zip(centres, values):
            if v * sign > 0:
                size = 10 + 60 * abs(v) / np.abs(values).max()
                s.dots(camera, lambda t, c=c: c, colour, round(size, 1), lambda t: 0.42 * window(s2 + 0.03, s3 - 0.02, t))

    grown = lambda t: ease(s1 + 0.09, s2 - 0.03, t)
    solved = lambda t: ease(s2 + 0.07, s3 - 0.05, t)
    s.arrows(camera, lambda t: places - (before + (after - before) * solved(t)) * grown(t) * 0.7,
             lambda t: (before + (after - before) * solved(t)) * grown(t) * 1.4, BLUE, 3.2,
             lambda t: alive(t) * (1 - 0.85 * ease(s4, s4 + 0.04, t)), 10)
    learnt = lambda t: ease(s3 + 0.10, s4 - 0.03, t)
    moved = lambda t: start + new * 0.55 * ease(s4 + 0.02, end - 0.02, t)
    s.arrows(camera, moved, lambda t: (old + (new - old) * learnt(t)) * 0.55, AQUA, 2, lambda t: 0.85 * alive(t), 7)
    s.dots(camera, moved, AQUA, 11, alive)
    s.dots(camera, lambda t: start[who] + (places[where] - start[who]) * flight(t, s1, s2), INK, 5, lambda t: window(s1 + 0.02, s2 - 0.03, t))
    s.dots(camera, lambda t: places[where] + (start[who] - places[where]) * flight(t, s3, s4), INK, 5, lambda t: window(s3 + 0.02, s4 - 0.03, t))
    s.legend([(AQUA, 'particle, with its velocity'), (BLUE, 'velocity on a cell face'), (ORANGE, 'high pressure: pushes water out'), ('#235a94', 'low pressure: draws water in')])
    s.stages(438, [
        (s1, s2, 'Particles to grid', AQUA, ['Particles hand their velocity', 'to the faces around them.']),
        (s2, s3, 'Pressure', ORANGE, ['Found for every cell, so that', 'no cell gains or loses water.']),
        (s3, s4, 'Grid to particles', BLUE, ['The corrected velocities', 'go back to the particles.']),
        (s4, end, 'Move', AQUA, ['Particles drift along.', 'The grid is wiped clean.']),
    ])
    s.save()


def sph_step():
    """One step of SPH around one particle, in water that is too dense in one place."""
    rng = np.random.default_rng(4)
    lattice = np.array([(i, j, k) for i in range(-2, 3) for j in range(-2, 3) for k in range(-2, 3)], float) * 0.5
    lattice = lattice[np.linalg.norm(lattice, axis=1) < 1.25] + rng.uniform(-0.05, 0.05, (np.sum(np.linalg.norm(lattice, axis=1) < 1.25), 3))
    distance = np.linalg.norm(lattice, axis=1)[:, None]
    start = lattice * (0.74 + 0.16 * np.clip(distance / 1.2, 0, 1))
    me = int(np.argmin(np.linalg.norm(start, axis=1)))
    start -= start[me]
    sim = Sph(None, 1.0, start.copy(), sound=5.0)
    crowded = sim.densities(start)[0][me]
    push = sim.push(start)
    trail = [start]
    for _ in range(240):  # with damping, so that it settles instead of swinging
        sim.step(0.004, damping=0.06)
        trail.append(sim.x.copy())
    relaxed = sim.densities(trail[-1])[0][me]
    near = np.linalg.norm(start - start[me], axis=1) < REACH
    near[me] = False
    print(f'  density {crowded:.2f} -> {relaxed:.2f}, {near.sum()} neighbours')

    s = Scene('sph-3d', 960, 540, 'One step of SPH in 3D, animated', 16, 72, 0.44)
    camera = Camera((0, 0, 0), 132, (480, 226), pitch=0.35)
    s1, s2, s3, s4, end = 0.02, 0.27, 0.50, 0.73, 0.96
    alive = lambda t: ease(0, 0.03, t) * (1 - ease(end, 1, t))

    def place(t):
        k = ease(s4 + 0.02, end - 0.03, t) * (len(trail) - 1)
        i = min(int(k), len(trail) - 2)
        return trail[i] + (trail[i + 1] - trail[i]) * (k - i)

    far = ~near
    far[me] = False
    s.dots(camera, lambda t: place(t)[far], '#4c606b', 12, alive)
    # The reach: three circles around the particle that grow with the search
    angle = np.linspace(0, 2 * math.pi, 37)
    ring = np.stack([np.cos(angle), np.sin(angle), 0 * angle], 1)
    rings = np.concatenate([np.stack([r[:-1], r[1:]], 1) for r in (ring, ring[:, [0, 2, 1]], ring[:, [2, 0, 1]])])
    s.lines(camera, lambda t: rings * REACH * ease(s1 + 0.02, s1 + 0.16, t) + place(t)[me], AQUA, 1.3, lambda t: 0.75 * window(s1, end - 0.02, t))
    s.lines(camera, lambda t: np.stack([place(t)[near], np.repeat(place(t)[me][None], near.sum(), 0)], 1), AQUA, 1.6, lambda t: 0.6 * window(s2 + 0.02, s3, t))
    s.dots(camera, lambda t: place(t)[near], '#4c606b', 12, lambda t: alive(t) * (1 - ease(s1 + 0.10, s1 + 0.18, t)))
    s.dots(camera, lambda t: place(t)[near], AQUA, 13, lambda t: ease(s1 + 0.10, s1 + 0.18, t) * alive(t))
    # Little messengers carry each neighbour's share to the particle
    delay = rng.uniform(0, 0.06, near.sum())[:, None]
    s.dots(camera, lambda t: start[near] * (1 - np.array([ease(s2 + 0.04 + d, s3 - 0.09 + d, t) for d in delay[:, 0]])[:, None]), INK, 5, lambda t: window(s2 + 0.04, s3 - 0.02, t))
    show = near.copy()
    show[me] = True
    length = np.linalg.norm(push[show], axis=1).max()
    s.arrows(camera, lambda t: place(t)[show], lambda t: push[show] / length * 0.5 * ease(s3 + 0.02, s3 + 0.14, t), ORANGE, 2.6, lambda t: window(s3 + 0.02, s4 + 0.06, t), 9)
    s.dots(camera, lambda t: place(t)[[me]], ORANGE, 18, alive)
    for text, a, b in ((f'density {crowded:.2f}: too crowded', s2 + 0.16, s4 + 0.06), (f'density {relaxed:.2f}: nearly at rest', end - 0.09, end)):
        values = [f'{window(a, b, t, 0.015):.2f}' for t in s.times]
        s.text(480, 34, text, 17, INK, 'middle', 600, f'opacity="{values[s.still]}"', s.animate('opacity', values))
    s.legend([(ORANGE, 'the particle we follow'), (AQUA, 'neighbours within reach R'), ('#4c606b', 'too far away to matter')])
    s.stages(438, [
        (s1, s2, 'Find neighbours', AQUA, ['Every particle within reach', 'counts, and no other.']),
        (s2, s3, 'Density', AQUA, ['Each adds its share,', 'close ones more than far ones.']),
        (s3, s4, 'Pressure', ORANGE, ['Where it is too dense,', 'particles push each other.']),
        (s4, end, 'Move', AQUA, ['They spread out until', 'the density is right again.']),
    ])
    s.save()


def dam_break():
    """The same block of water, let go in the same box, with both solvers."""
    n, h, block, seconds, frames = (14, 3, 8), 0.05, (4, 3, 6), 2.0, 60
    rng = np.random.default_rng(2)
    spots = (np.array(list(np.ndindex(*(2 * b for b in block))), float) + 0.5) * h / 2
    spots += rng.uniform(-0.1, 0.1, spots.shape) * h
    runs = {}
    apic = Apic(n, h, spots.copy(), np.zeros_like(spots))
    sph = Sph(n, h, spots.copy())
    runs['PIC / APIC'], runs['SPH'] = [apic.x.copy()], [sph.x.copy()]
    for _ in range(frames):
        for _ in range(4):
            dt = seconds / frames / 4
            apic.to_grid()
            apic.project(dt, 9.81)
            apic.to_particles()
            apic.move(dt)
        for _ in range(12):
            sph.step(seconds / frames / 12, 9.81)
        runs['PIC / APIC'].append(apic.x.copy())
        runs['SPH'].append(sph.x.copy())
    for name, run in runs.items():
        print(f'  {name}: water stands {np.percentile(run[-1][:, 2], 95) / h:.2f} cells high at the end, {block[0] * block[2] / n[0]:.2f} expected')

    s = Scene('solvers-3d', 960, 410, 'The same dam break with both solvers in 3D, animated', 8, 54, 0.32)
    shades = ['#1d5fa8', '#2f86d6', '#4fb0e8', '#8fd6f2']
    for k, (name, run) in enumerate(runs.items()):
        camera = Camera(np.array(n) / 2, 26, (244 + k * 472, 214), yaw=0.42, swing=0.22, pitch=0.36, distance=40)
        s.text(244 + k * 472, 40, name, 18, INK, 'middle', 600)
        s.text(244 + k * 472, 64, ['pressure solved on a grid', 'particles push each other'][k], 14, DIM, 'middle')
        s.lines(camera, lambda t: box_edges(n), LINE, 1.5)
        if k == 0:
            floor = np.array([((i, 0, 0), (i, n[1], 0)) for i in range(1, n[0])] + [((0, j, 0), (n[0], j, 0)) for j in range(1, n[1])], float)
            s.lines(camera, lambda t: floor, LINE, 0.8)

        def place(t, run=run):
            f = min(max((t - 0.06) / 0.84, 0), 1) * frames
            i = min(int(f), frames - 1)
            return (run[i] + (run[i + 1] - run[i]) * (f - i)) / h

        alive = lambda t: ease(0, 0.03, t) * (1 - ease(0.94, 1, t))
        # Colour by where a particle started, from the bottom up. The back is drawn first.
        level = np.minimum((spots[:, 2] / h / block[2] * 4).astype(int), 3)
        slab = np.minimum((spots[:, 1] / h).astype(int), 2)
        for depth in (2, 1, 0):
            for c in range(4):
                pick = (slab == depth) & (level == c)
                s.dots(camera, lambda t, pick=pick: place(t)[pick], shades[c], 8.5, alive)
    s.text(480, 392, f'{len(spots)} particles each. Slowed down {8 * 0.84 / seconds:.1f} times. Colours show how high the water stood at the start.', 13.5, DIM, 'middle')
    s.save()


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for draw in (apic_step, sph_step, dam_break):
        draw()
