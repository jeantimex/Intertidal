"""Draws the animated foam diagrams of the README (docs/images/foam-*-anim.svg).

An SVG in a README cannot run scripts, but it can play animations. Everything is worked out here for a number of
moments and written into the file as key frames, with the rules and constants of the shaders wherever they fit.

Run: python docs/figures_foam.py    (needs numpy)
"""

import math

import numpy as np

from figures import AQUA, BLUE, CARD, DIM, INK, LINE, ORANGE, ROCK, Fig

FOAM = '#dfe9ee'
WATER = '#1c5a72'


def short(value):
    """A number with at most one decimal, in as few characters as possible."""
    return f'{value:.1f}'.removesuffix('.0')


def ease(a, b, x):
    """Smooth ramp from 0 at `a` to 1 at `b`."""
    t = min(max((x - a) / (b - a), 0), 1)
    return t * t * (3 - 2 * t)


class Animated(Fig):
    """A figure whose shapes take lists of values, one per key frame. `still` is the frame shown without animation."""

    def __init__(self, name, w, h, title, seconds, frames, still):
        super().__init__(name, w, h, title)
        self.seconds, self.frames, self.still = seconds, frames, int(still * frames)
        self.times = [i / frames for i in range(frames + 1)]

    def animate(self, attribute, values):
        """Key frames of one attribute, or nothing if it never changes."""
        if len(set(values)) == 1:
            return ''
        return (
            f'<animate attributeName="{attribute}" dur="{self.seconds}s" repeatCount="indefinite" '
            f'values="{";".join(values)}"/>'
        )

    def shape(self, tag, moving, fixed):
        """An element. `moving` maps attributes to a function of time (0 to 1) that returns text."""
        rows = {k: [f(t) for t in self.times] for k, f in moving.items()}
        start = ' '.join(f'{k}="{v[self.still]}"' for k, v in rows.items())
        self.add(f'<{tag} {start} {fixed}>{"".join(self.animate(k, v) for k, v in rows.items())}</{tag}>')

    def moving_text(self, x, y, text, opacity, size=15, fill=INK, anchor='middle', weight=600):
        values = [f'{opacity(t):.2f}' for t in self.times]
        self.add(
            f'<text x="{x}" y="{y}" font-size="{size}" fill="{fill}" text-anchor="{anchor}" font-weight="{weight}" '
            f'opacity="{values[self.still]}">{text}{self.animate("opacity", values)}</text>'
        )


def outline(points):
    return 'M' + 'L'.join(f'{short(x)},{short(y)}' for x, y in points)


# ---- Birth: swaying, slamming, tumbling ----------------------------------------------------------------------------


def birth():
    f = Animated('foam-birth-anim', 960, 420, 'When water traps air: swaying, slamming and tumbling, animated', 6, 48, 0.62)
    random = np.random.default_rng(4)
    width, top, level, floor = 280, 24, 170, 258

    def panel(k, title, result, colour):
        x = 30 + k * 310
        f.rect(x, top, width, 372, CARD, LINE, 12)
        f.text(x + 18, 54, title, 17, weight=600)
        f.text(x + width - 18, 54, result, 14, colour, 'end', 600)
        return x

    def gauge(x, y, label, unit, value, low, high, limit):
        """A bar for one measured quantity, with the range over which the birth rate rises."""
        left, length = x + 18, width - 36
        at = lambda v: left + min(v / limit, 1) * length
        f.text(left, y - 9, label, 13, DIM)
        f.text(left + length, y - 9, unit, 12.5, DIM, 'end')
        f.rect(left, y, length, 8, '#0d1418', LINE, 4, 1)
        f.rect(at(low), y, at(high) - at(low), 8, '#2b4a45', 'none', 0, 0)
        f.shape(
            'rect',
            {
                'width': lambda t: short(at(value(t)) - left),
                'fill': lambda t: AQUA if value(t) > low else BLUE,
            },
            f'x="{left}" y="{y}" height="8" rx="4"',
        )

    def water(x, height):
        """The body of water below a moving surface. `height(u, t)` is measured upwards from the level."""

        def shape(t):
            surface = [(x + 2 + u * (width - 4), level - height(u, t)) for u in np.linspace(0, 1, 29)]
            return outline([(x + 2, floor), *surface, (x + width - 2, floor)]) + 'Z'

        f.shape('path', {'d': shape}, f'fill="{WATER}" stroke="{BLUE}" stroke-width="2"')

    def bubble(path, born, radius, gone=0.94):
        def grown(t):
            return radius * ease(born, born + 0.05, t) * (1 - ease(gone, 0.99, t))

        f.shape(
            'circle',
            {
                'cx': lambda t: short(path(max(t, born))[0]),
                'cy': lambda t: short(path(max(t, born))[1]),
                'r': lambda t: short(grown(t)),
            },
            f'fill="{FOAM}" fill-opacity=".45" stroke="{FOAM}" stroke-width="1.2"',
        )

    # Swaying: whole periods per loop, slow and smooth.
    x = panel(0, 'Swaying', 'no foam', DIM)
    water(x, lambda u, t: 9 * math.sin(2 * math.pi * (u * 1.2 - t)))
    gauge(x, 308, 'churn', '1/s', lambda t: 9 + 3 * math.sin(4 * math.pi * t), 30, 100, 120)
    gauge(x, 358, 'speed', 'm/s', lambda t: 0.13 + 0.05 * math.sin(4 * math.pi * t), 0.5, 1.0, 1.6)

    # Slamming: a front runs into the rock at t = 0.4 and is thrown up.
    x = panel(1, 'Slamming', 'foam at once', AQUA)
    wall = 0.80
    front = lambda t: -0.1 + 0.9 * ease(0, 0.42, t) ** 1.2
    thrown = lambda t: ease(0.38, 0.50, t) * (1 - ease(0.52, 0.82, t))

    def slam(u, t):
        body = 26 * (1 - ease(front(t) - 0.05, front(t) + 0.10, u)) * (1 - ease(0.45, 0.95, t))
        return -8 + body + 62 * thrown(t) * math.exp(-(((u - wall) / 0.11) ** 2))

    water(x, slam)
    f.path(
        [(x + width * wall, floor), (x + width * 0.83, 178), (x + width * 0.81, 120), (x + width * 0.88, 74)]
        + [(x + width - 2, 70), (x + width - 2, floor)],
        LINE, 1.5, ROCK, close=True,
    )
    for i in range(34):
        angle, speed = random.uniform(1.65, 2.9), random.uniform(10, 48)
        start = x + width * wall - 8 + random.uniform(-8, 2)
        rest = x + width * random.uniform(0.16, 0.76)
        born = 0.40 + random.uniform(0, 0.09)

        def path(t, angle=angle, speed=speed, start=start, rest=rest, born=born):
            flight = min((t - born) / 0.30, 1)
            y = level - 26 * (1 - flight) - speed * math.sin(angle) * 4 * flight * (1 - flight) * 0.8
            u = (start + (rest - start) * flight - x) / width
            return start + (rest - start) * flight, y - slam(u, t) * flight - 2

        bubble(path, born, random.uniform(3, 6))
    hit = lambda t: ease(0.36, 0.42, t) * (1 - ease(0.48, 0.66, t))
    gauge(x, 308, 'churn: squeeze', '1/s', lambda t: 8 + 104 * hit(t), 30, 100, 120)
    gauge(x, 358, 'speed', 'm/s', lambda t: 0.15 + 1.25 * ease(0.05, 0.3, t) * (1 - ease(0.46, 0.8, t)), 0.5, 1.0, 1.6)

    # Tumbling: a crest rolls through the panel and leaves foam behind.
    x = panel(2, 'Tumbling', 'foam behind it', AQUA)
    crest = lambda t: 0.12 + 0.72 * ease(0.05, 0.85, t)
    strength = lambda t: ease(0.10, 0.28, t) * (1 - ease(0.70, 0.90, t))

    def roll(u, t):
        d = u - crest(t)
        return -6 + 38 * strength(t) * math.exp(-((d / (0.16 if d < 0 else 0.07)) ** 2))

    water(x, roll)
    centre = lambda t: (x + width * (crest(t) - 0.01), level - 14 * strength(t))
    for k in range(3):

        def arc(t, k=k):
            a0 = 2 * math.pi * (5 * t + k / 3)
            cx, cy = centre(t)
            return outline([(cx + 17 * math.cos(a0 + a), cy + 17 * math.sin(a0 + a)) for a in np.linspace(0, 1.5, 7)])

        f.shape(
            'path',
            {'d': arc, 'opacity': lambda t: f'{strength(t):.2f}'},
            f'fill="none" stroke="{ORANGE}" stroke-width="2.5" stroke-linecap="round"',
        )
    for i in range(34):
        born = random.uniform(0.24, 0.78)
        radius, turn, phase = random.uniform(3, 6), random.uniform(5, 16), random.uniform(0, 6.3)
        home = crest(born) - 0.04 + random.uniform(-0.05, 0.03)

        def path(t, born=born, turn=turn, phase=phase, home=home):
            settled = ease(born, born + 0.14, t)
            cx, cy = centre(born)
            a = phase + 26 * (t - born)
            on_top = level - roll(home, t) - 2
            y = (cy + turn * math.sin(a)) * (1 - settled) + on_top * settled
            return x + width * home + turn * math.cos(a) * (1 - settled), y

        bubble(path, born, radius)
    gauge(x, 308, 'churn: spin', '1/s', lambda t: 8 + 82 * strength(t), 30, 100, 120)
    gauge(x, 358, 'speed', 'm/s', lambda t: 0.2 + 0.95 * strength(t), 0.5, 1.0, 1.6)
    f.save()


# ---- Rafts: gathering, touching, bursting --------------------------------------------------------------------------


def rafts():
    """A patch of foam seen from above, simulated with the forces of diffuse.wgsl on a small number of specks."""
    scale, size = 14.0, np.array([64.0, 21.0])  # pixels per millimetre; millimetres
    frames, substeps = 60, 14
    random = np.random.default_rng(11)
    count, large = 170, 7
    position = random.uniform(0.02, 0.98, (count, 2)) * size
    fine = np.full(count, 0.78)
    full = np.concatenate([random.uniform(1.6, 2.5, large), np.zeros(count - large)])
    origin = position.copy()
    slam_at = 0.74

    radii, places = [], []
    for frame in range(frames + 1):
        t = frame / frames
        slam = ease(slam_at - 0.02, slam_at + 0.02, t) * (1 - ease(slam_at + 0.10, slam_at + 0.18, t))
        calm = ease(0.22, 0.60, t) * (1 - ease(slam_at - 0.01, slam_at + 0.01, t))
        radius = np.maximum(fine, full * calm)
        places.append(position.copy())
        radii.append(radius)
        for _ in range(substeps):
            offset = position[None] - position[:, None]
            distance = np.linalg.norm(offset, axis=2) + 1e-9
            # Every speck drifts towards the centre of the foam around it. The range is shortened to fit the picture.
            weight = np.exp(-0.5 * (distance / 3.4) ** 2)
            pull = (weight[..., None] * offset).sum(1) / weight.sum(1)[:, None]
            move = pull * 0.030 * (1 - slam)
            # Bubbles that touch push each other apart. Mass goes with the cube of the radius.
            reach = radius[None] + radius[:, None]
            overlap = np.maximum(reach - distance, 0) * (distance > 1e-6)
            mass = radius**3
            share = mass[None] / (mass[None] + mass[:, None])
            move -= (offset / distance[..., None] * (overlap * share)[..., None]).sum(1) * 0.42
            # Slow eddies draw foam into threads; the crash stirs hard.
            x, y = position.T
            eddy = np.stack([np.sin(x * 0.21 + 1) * np.cos(y * 0.33), -np.cos(x * 0.21 + 1) * np.sin(y * 0.33) * 0.64], 1)
            move += eddy * 0.016 + slam * random.normal(0, 0.62, (count, 2))
            position = np.clip(position + move, 0.9, size - 0.9)
        if t > slam_at + 0.12:
            # Back to the start, so that the loop closes.
            position += (origin - position) * 0.45
    places[-1] = places[0]
    radii[-1] = radii[0]

    f = Animated('foam-rafts-anim', 960, 420, 'Foam gathers into rafts, large bubbles grow and burst, animated', 10, frames, 0.64)
    left, top = 32, 70
    f.rect(left, top, size[0] * scale, size[1] * scale, '#12333f', LINE, 10)
    at = lambda i, k: lambda t: short((left, top)[k] + places[round(t * frames)][i][k] * scale)
    shared = f'stroke="{FOAM}"'
    for i in range(count - 1, -1, -1):
        is_large = i < large
        wide = (lambda i: lambda t: short(radii[round(t * frames)][i] * scale * 0.97))(i)
        moving = {'cx': at(i, 0), 'cy': at(i, 1), 'r': wide}
        f.shape('circle', moving, f'{shared} fill="{"#12333f" if is_large else FOAM}" fill-opacity="{".9" if is_large else ".34"}" stroke-width="{2.6 if is_large else 1.3}"')
    phases = [
        (-1, 0.20, 'Fresh foam: fine bubbles, scattered'),
        (0.22, 0.42, 'They drift together and stick where they touch'),
        (0.44, slam_at - 0.02, 'Quiet water: a few bubbles merge and grow, the fine ones make room'),
        (slam_at, 0.93, 'A wave hits: large bubbles burst, the raft tears'),
        (0.95, 2, 'Fresh foam: fine bubbles, scattered'),
    ]
    for a, b, text in phases:
        f.moving_text(480, 44, text, lambda t, a=a, b=b: ease(a - 0.015, a + 0.015, t) * (1 - ease(b - 0.015, b + 0.015, t)), 17)
    f.text(480, 394, 'Seen from above, about 6 cm wide. Time runs faster here, and foam gathers over a shorter range than in the simulation.', 13, DIM, 'middle')
    f.save()


# ---- Light: why foam is white --------------------------------------------------------------------------------------

INDEX = 0.8


def reflected(s):
    """Fresnel's equations for air inside a denser film. `s` is the sine of the angle at which light meets the wall."""
    passing = 1 - (s / INDEX) ** 2
    if passing <= 0:
        return 1.0
    facing, inside = math.sqrt(max(1 - s * s, 0)), math.sqrt(passing)
    across = (facing - INDEX * inside) / (facing + INDEX * inside)
    along = (INDEX * facing - inside) / (INDEX * facing + inside)
    return 0.5 * (across**2 + along**2)


def light():
    f = Animated('foam-light-anim', 960, 400, 'Why foam is white: light at the wall of a bubble, animated', 8, 64, 0.36)
    offset = lambda t: 0.97 * 0.5 * (1 - math.cos(2 * math.pi * t))

    # A bubble from the side, with a ray of sight that sweeps from the middle to the rim.
    cx, cy, r = 165, 228, 96
    f.text(30, 40, 'Looking down at one bubble', 16, weight=600)
    f.dot(cx, cy, r, '#12333f', FOAM, 2.5)
    f.text(cx, cy + r + 34, 'air inside, denser film outside', 13.5, DIM, 'middle')

    def bend(t):
        s = offset(t)
        hit = np.array([cx + r * s, cy - r * math.sqrt(1 - s * s)])
        normal = (hit - [cx, cy]) / r
        down = np.array([0.0, 1.0])
        facing = -down @ normal
        mirror = hit + (down + 2 * facing * normal) * 110
        passing = 1 - (s / INDEX) ** 2
        through = hit
        if passing > 0:
            ray = down / INDEX + (facing / INDEX - math.sqrt(passing)) * normal
            through = hit + ray * (-2 * (hit - [cx, cy]) @ ray)
        return hit, mirror, through, reflected(s)

    ray = lambda a, b: f'fill="none" stroke-width="{b}" stroke-linecap="round" stroke="{a}"'
    f.shape('path', {'d': lambda t: outline([(bend(t)[0][0], 66), bend(t)[0]])}, ray(INK, 2.5))
    f.shape('path', {'d': lambda t: outline([bend(t)[0], bend(t)[2]]), 'opacity': lambda t: f'{1 - bend(t)[3]:.2f}'}, ray(BLUE, 3.5))
    f.shape('path', {'d': lambda t: outline([bend(t)[0], bend(t)[1]]), 'opacity': lambda t: f'{max(bend(t)[3], .04):.2f}'}, ray(FOAM, 3.5))
    total = lambda t: ease(0.77, 0.81, offset(t))
    f.moving_text(cx, 382, 'passes: the dark water shows', lambda t: 1 - total(t), 14, '#6fb1f5')
    f.moving_text(cx, 382, 'cannot pass: it mirrors the sky', total, 14, FOAM)

    # How much is reflected.
    f.text(345, 40, 'How much is reflected', 16, weight=600)
    X, Y = f.axes(380, 92, 240, 218, (0, 1), (0, 100), (0, 0.2, 0.4, 0.6, 0.8, 1), (0, 25, 50, 75, 100), 'from the middle (0) to the rim (1)', 'share of the light (%)')
    f.path([(X(i / 200), Y(100 * reflected(i / 200))) for i in range(200)], AQUA, 2.5)
    f.shape('circle', {'cx': lambda t: short(X(offset(t))), 'cy': lambda t: short(Y(100 * reflected(offset(t))))}, f'r="6" fill="{ORANGE}"')

    # The same bubble from above, and many of them.
    stops = ''.join(f'<stop offset="{i * 5}%" stop-color="{FOAM}" stop-opacity="{0.06 + 0.88 * reflected(i / 20):.2f}"/>' for i in range(21))
    f.add(f'<defs><radialGradient id="ring">{stops}</radialGradient><clipPath id="patch"><rect x="680" y="190" width="250" height="150" rx="10"/></clipPath></defs>')
    f.text(680, 40, 'Seen from above', 16, weight=600)
    f.rect(680, 62, 250, 112, '#12333f', LINE, 10)
    f.add('<circle cx="742" cy="118" r="42" fill="url(#ring)"/>')
    f.lines(800, 106, ['one bubble:', 'clear middle,', 'bright ring'], 14, INK)
    f.rect(680, 190, 250, 150, '#12333f', LINE, 10)
    random = np.random.default_rng(3)
    circles = []
    for row in range(17):
        for column in range(25):
            x = 676 + column * 11 + (row % 2) * 5.5 + random.uniform(-1.4, 1.4)
            y = 190 + row * 9.6 + random.uniform(-1.4, 1.4)
            if math.hypot(x - 860, y - 262) > 27 and math.hypot(x - 745, y - 292) > 19:
                circles.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{random.uniform(5.6, 7.4):.1f}"/>')
    f.add(f'<g clip-path="url(#patch)"><g fill="url(#ring)">{"".join(circles)}<circle cx="860" cy="262" r="24"/><circle cx="745" cy="292" r="16"/></g></g>')
    f.text(805, 366, 'many: the rings merge into white', 14, INK, 'middle')
    f.save()


if __name__ == '__main__':
    birth()
    rafts()
    light()
