"""Draws the diagrams of the README (docs/images/*.svg). Curves use the same formulas and constants as the shaders.
Run: python docs/figures.py"""
import math, os, random
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'images')
BG, CARD, LINE, INK, DIM = '#10181d', '#18242b', '#34454f', '#e8eff2', '#9fb0b8'
BLUE, ORANGE, AQUA, ROCK = '#338ced', '#e76624', '#00a888', '#5b524b'
FONT = "font-family=\"'Segoe UI',system-ui,-apple-system,'Helvetica Neue',Arial,sans-serif\""

def smooth(a, b, x):
    t = min(max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t)

class Fig:
    def __init__(self, name, w, h, title):
        self.name, self.w, self.h, self.title, self.o = name, w, h, title, []
    def add(self, s): self.o.append(s)
    def text(self, x, y, s, size=15, fill=INK, anchor='start', weight=400, style=''):
        s = str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
        self.add(f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" fill="{fill}" text-anchor="{anchor}" font-weight="{weight}" {style}>{s}</text>')
    def lines(self, x, y, rows, size=14, fill=DIM, anchor='start', step=20):
        for i, r in enumerate(rows): self.text(x, y + i * step, r, size, fill, anchor)
    def rect(self, x, y, w, h, fill=CARD, stroke=LINE, r=8, sw=1.5, extra=''):
        self.add(f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" rx="{r}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" {extra}/>')
    def line(self, x1, y1, x2, y2, c=LINE, sw=1.5, extra=''):
        self.add(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{c}" stroke-width="{sw}" {extra}/>')
    def arrow(self, x1, y1, x2, y2, c=DIM, sw=2, head=8, extra=''):
        l = math.hypot(x2 - x1, y2 - y1)
        if l < 1e-6: return
        ux, uy = (x2 - x1) / l, (y2 - y1) / l; head = min(head, l * .6); bx, by = x2 - ux * head, y2 - uy * head
        self.line(x1, y1, bx, by, c, sw, extra)
        self.add(f'<path d="M{x2:.1f},{y2:.1f}L{bx - uy * head * .5:.1f},{by + ux * head * .5:.1f}L{bx + uy * head * .5:.1f},{by - ux * head * .5:.1f}Z" fill="{c}"/>')
    def dot(self, x, y, r=4, c=BLUE, stroke='none', sw=1.5, extra=''):
        self.add(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}" fill="{c}" stroke="{stroke}" stroke-width="{sw}" {extra}/>')
    def path(self, pts, c=BLUE, sw=2, fill='none', extra='', close=False):
        d = 'M' + 'L'.join(f'{x:.1f},{y:.1f}' for x, y in pts) + ('Z' if close else '')
        self.add(f'<path d="{d}" fill="{fill}" stroke="{c}" stroke-width="{sw}" stroke-linejoin="round" {extra}/>')
    def box(self, x, y, w, h, title, sub=(), edge=LINE, extra=''):
        self.rect(x, y, w, h, stroke=edge, extra=extra); n = len(sub); ty = y + h / 2 - n * 9 + 5
        self.text(x + w / 2, ty, title, 15, INK, 'middle', 600)
        for i, s in enumerate(sub): self.text(x + w / 2, ty + 19 + i * 17, s, 12.5, DIM, 'middle')
    def axes(self, x, y, w, h, xr, yr, xt, yt, xl, yl):
        """Plot frame; returns the mapping from data to picture."""
        fx = lambda v: x + (v - xr[0]) / (xr[1] - xr[0]) * w; fy = lambda v: y + h - (v - yr[0]) / (yr[1] - yr[0]) * h
        for v in yt: self.line(x, fy(v), x + w, fy(v), '#26343c', 1); self.text(x - 8, fy(v) + 4, f'{v:g}', 12.5, DIM, 'end')
        for v in xt: self.text(fx(v), y + h + 19, f'{v:g}', 12.5, DIM, 'middle'); self.line(fx(v), y + h, fx(v), y + h + 4, LINE, 1)
        self.line(x, y + h, x + w, y + h, LINE); self.text(x + w / 2, y + h + 40, xl, 13, DIM, 'middle'); self.text(x, y - 12, yl, 13, DIM)
        return fx, fy
    def save(self):
        with open(os.path.join(OUT, self.name + '.svg'), 'w', encoding='utf8', newline='\n') as f:
            f.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {self.w} {self.h}" width="{self.w}" height="{self.h}" role="img" aria-label="{self.title}" {FONT}>\n<title>{self.title}</title>\n<rect width="{self.w}" height="{self.h}" rx="14" fill="{BG}"/>\n' + '\n'.join(self.o) + '\n</svg>\n')

def pipeline():
    f = Fig('pipeline', 960, 560, 'One time step, and one frame')
    f.rect(20, 20, 920, 178, 'none', BLUE, 12, 1.5); f.text(38, 46, 'Liquid solver: PIC / APIC', 16, INK, weight=600); f.text(922, 46, 'every time step', 13, DIM, 'end')
    b = [('Sort', ['every 12th step']), ('P2G', ['particles', 'to grid']), ('Forces', ['gravity, waves,', 'fill fraction']), ('Pressure', ['red-black SOR']), ('Project', ['subtract', 'gradient']), ('G2P', ['grid to', 'particles, move'])]
    for i, (t, s) in enumerate(b):
        x = 38 + i * 149; f.box(x, 66, 128, 110, t, s, BLUE)
        if i < 5: f.arrow(x + 129, 121, x + 148, 121)
    f.arrow(480, 199, 480, 226); f.rect(20, 228, 920, 62, CARD, LINE, 12)
    f.text(480, 254, 'Shared state: the only thing the stages below know about the solver', 15, INK, 'middle', 600)
    f.text(480, 276, 'particle position, velocity and velocity gradient  ·  cell counts and fill fraction  ·  grid velocity', 13.5, DIM, 'middle')
    f.arrow(250, 291, 250, 318); f.arrow(710, 291, 710, 318)
    f.rect(20, 320, 450, 220, 'none', AQUA, 12); f.text(38, 346, 'Whitewater', 16, INK, weight=600); f.text(452, 346, 'every time step', 13, DIM, 'end')
    for (x, y, t, s) in [(38, 364, 'Emit', ['where air is trapped']), (252, 364, 'Count', ['foam per area,', 'bubbles per volume']), (252, 456, 'Cohesion', ['crowding, clumping']), (38, 456, 'Move', ['spray, foam, bubbles'])]: f.box(x, y, 200, 72, t, s, AQUA)
    f.arrow(239, 400, 251, 400); f.arrow(352, 437, 352, 455); f.arrow(251, 492, 239, 492)
    f.rect(490, 320, 450, 220, 'none', ORANGE, 12); f.text(508, 346, 'Picture', 16, INK, weight=600); f.text(922, 346, 'once per frame', 13, DIM, 'end')
    for (x, y, t, s) in [(508, 364, 'Splat', ['particles to density']), (722, 364, 'Smooth', ['two passes']), (722, 456, 'Ray march', ['find the surface']), (508, 456, 'Shade', ['water, then foam,', 'domes and drops'])]: f.box(x, y, 200, 72, t, s, ORANGE)
    f.arrow(709, 400, 721, 400); f.arrow(822, 437, 822, 455); f.arrow(721, 492, 709, 492); f.save()

def mac():
    f = Fig('staggered-grid', 960, 400, 'The staggered grid and trilinear weights'); s = 120; x0, y0 = 50, 80
    f.text(50, 44, 'Where each quantity lives', 16, weight=600)
    for j in range(2):
        for i in range(3): f.rect(x0 + i * s, y0 + j * s, s, s, CARD, LINE, 0)
    for j in range(2):
        for i in range(3): f.dot(x0 + (i + .5) * s, y0 + (j + .5) * s, 5, INK)
        for i in range(4): f.arrow(x0 + i * s - 15, y0 + (j + .5) * s, x0 + i * s + 17, y0 + (j + .5) * s, BLUE, 3, 10)
    for j in range(3):
        for i in range(3): f.arrow(x0 + (i + .5) * s, y0 + j * s + 15, x0 + (i + .5) * s, y0 + j * s - 17, ORANGE, 3, 10)
    f.dot(56, 352, 5, INK); f.text(70, 357, 'pressure, fill, count', 14, DIM); f.arrow(214, 352, 244, 352, BLUE, 3, 10); f.text(252, 357, 'x velocity', 14, DIM); f.arrow(344, 364, 344, 336, ORANGE, 3, 10); f.text(356, 357, 'vertical velocity', 14, DIM)
    X, Y, S = 580, 80, 240; f.text(X - 40, 44, 'Weights of one particle on four x faces', 16, weight=600)
    fx, fy = .65, .30; px, py = X + fx * S, Y + S - fy * S
    f.rect(X, Y, S, S, CARD, LINE, 0); f.line(px, Y, px, Y + S, DIM, 1, 'stroke-dasharray="4 5"'); f.line(X, py, X + S, py, DIM, 1, 'stroke-dasharray="4 5"')
    for i in (0, 1):
        for j in (0, 1):
            w = (fx if i else 1 - fx) * (fy if j else 1 - fy); cx, cy = X + i * S, Y + S - j * S
            f.dot(cx, cy, 30 * math.sqrt(w), BLUE, 'none', 0, 'fill-opacity="0.35"'); f.arrow(cx - 14, cy, cx + 16, cy, BLUE, 3, 10)
            f.text(cx + (30 if i else -26), cy + (26 if not j else -16), f'{w:.3f}', 15, INK, 'start' if i else 'end', 600)
    f.dot(px, py, 8, AQUA); f.text(px + 13, py - 11, 'particle', 14); f.text(X + S / 2, Y + S + 56, f'position inside the cell of faces: ({fx:.2f}, {fy:.2f}).  The four weights add up to 1.', 13.5, DIM, 'middle'); f.save()

def transfer():
    f = Fig('pic-apic', 960, 430, 'PIC and APIC transfers compared')
    v, C = (24, -8), ((0, .30), (-.30, 0))
    for k, (X, name, sub) in enumerate([(40, 'PIC', 'one velocity per particle'), (500, 'APIC', 'a velocity and its gradient per particle')]):
        f.rect(X, 24, 420, 382, CARD, LINE, 12); f.text(X + 22, 56, name, 20, weight=600); f.text(X + 22 + (48 if not k else 62), 56, sub, 14, DIM); S = 190; x0, y0 = X + 105, 114; f.rect(x0, y0, S, S, BG, LINE, 0); px, py = x0 + .5 * S, y0 + .5 * S
        for i in (0, 1):
            for j in (0, 1):
                cx, cy = x0 + i * S, y0 + j * S; dx, dy = cx - px, cy - py; ux = v[0] + (C[0][0] * dx + C[0][1] * dy if k else 0); uy = v[1] + (C[1][0] * dx + C[1][1] * dy if k else 0)
                f.dot(cx, cy, 5, DIM); f.arrow(cx, cy, cx + ux * 1.35, cy + uy * 1.35, BLUE, 3.5, 11)
        f.dot(px, py, 9, AQUA); f.arrow(px, py, px + v[0] * 1.35, py + v[1] * 1.35, AQUA, 3.5, 11)
        if k: f.add(f'<path d="M{px - 34:.0f},{py + 20:.0f}A40,40 0 0 0 {px + 36:.0f},{py + 16:.0f}" fill="none" stroke="{AQUA}" stroke-width="2.5"/>'); f.arrow(px + 32, py + 22, px + 39, py + 9, AQUA, 2.5, 9)
        f.lines(X + 22, 356, ['Every corner receives the same velocity. The spin', 'around the particle is averaged away each step.'] if not k else ['Each corner receives the velocity the flow has at', 'that corner. Spin, shear and stretch survive.'], 14.5, INK, step=22)
    f.save()

def window():
    f = Fig('local-window', 960, 370, 'Adding up particles in workgroup memory'); s = 30; x0, y0 = 40, 76; random.seed(4)
    f.text(40, 44, '1. One workgroup, 256 neighbouring particles', 16, weight=600)
    for j in range(8):
        for i in range(8): f.rect(x0 + i * s, y0 + j * s, s, s, '#1d3350' if 2 <= i < 6 and 2 <= j < 6 else CARD, LINE, 0, 1)
    f.rect(x0 + 2 * s, y0 + 2 * s, 4 * s, 4 * s, 'none', BLUE, 0, 2.5)
    for _ in range(90): f.dot(x0 + (2 + random.random() * 4) * s, y0 + (2 + random.random() * 4) * s, 2.6, AQUA)
    for q in [(1.7, 3.2), (6.3, 4.6), (4.4, 1.6), (3.1, 6.35)]: f.dot(x0 + q[0] * s, y0 + q[1] * s, 2.6, AQUA)
    f.lines(300, 116, ['Blue: the 4³ block the', 'particles were sorted into.', '', 'Outer cells: two more on', 'each side, for drift since', 'the last sort and for the', 'reach of the weights.'], 14); f.arrow(500, 196, 560, 196, INK, 3, 12)
    f.text(590, 44, '2. The whole window is written once', 16, weight=600)
    for j in range(11):
        for i in range(11): f.rect(590 + i * 22, 76 + j * 22, 22, 22, '#1d3350' if 1 <= i < 9 and 2 <= j < 10 else CARD, LINE, 0, 1)
    f.rect(590 + 22, 76 + 44, 176, 176, 'none', BLUE, 0, 2.5); f.lines(848, 116, ['Grid in', 'GPU memory'], 14); f.text(40, 348, 'Drawn in 2D. In 3D the window is 8 × 8 × 8 cells, each with three weights and three momenta stored as integers.', 13.5, DIM); f.save()

def frac(a, b): return 1 if a >= 0 and b >= 0 else 0 if a < 0 and b < 0 else max(a, b) / abs(a - b)
def boundaries():
    f = Fig('boundaries', 960, 430, 'Partly open cells and the free surface'); s = 82; x0, y0 = 40, 78; f.text(40, 44, 'Rock: each face is open by a fraction', 16, weight=600)
    sd = lambda i, j: i * .5 + (4 - j) * .84 - 2.3
    f.add(f'<clipPath id="c"><rect x="{x0}" y="{y0}" width="{4 * s}" height="{3.5 * s}"/></clipPath>')
    for j in range(4):
        for i in range(4): f.rect(x0 + i * s, y0 + j * s, s, s if j < 3 else s / 2, CARD, LINE, 0, 1)
    # rock line: .5 i + .84 (4 - j) = 2.3
    y = lambda i: y0 + (4 - (2.3 - .5 * i) / .84) * s
    f.path([(x0, y(0)), (x0 + 4 * s, y(4)), (x0 + 4 * s, y0 + 5 * s), (x0, y0 + 5 * s)], ROCK, 0, ROCK, 'clip-path="url(#c)" fill-opacity="0.8"', True)
    for i in range(1, 4):
        for j in range(3):
            w = frac(sd(i, j), sd(i, j + 1)); X = x0 + i * s; 
            if w: f.line(X, y0 + j * s + 3, X, y0 + (j + w) * s - (3 if w == 1 else 0), BLUE, 5)
            if w < 1: f.text(X + 9, y0 + j * s + 22, f'{w:.2f}' if w else '0', 13.5, INK, weight=600)
    f.text(x0 + 40, y0 + 3.3 * s, 'rock', 15, INK, 'middle'); f.text(x0 + 2.5 * s, y0 + .6 * s, 'water', 15, INK, 'middle')
    f.lines(40, 392, ['Blue: open part of the vertical faces. Fluxes through', 'a face are multiplied by it, so the rock is not a staircase.'], 13.5)
    X, W = 500, 400; f.text(X - 20, 44, 'Air: the surface lies between two cell centres', 16, weight=600); fc, fn = .86, .18; th = (fc - .5) / (fc - fn)
    a, b = X + 90, X + 310; f.rect(X, 78, 200, 92, '#17344a', LINE, 0); f.rect(X + 200, 78, 200, 92, CARD, LINE, 0); f.dot(a, 124, 6, INK); f.dot(b, 124, 6, INK); f.text(a, 105, 'liquid cell c', 14, INK, 'middle'); f.text(b, 105, 'air cell n', 14, INK, 'middle')
    zx = a + th * (b - a); f.line(zx, 78, zx, 340, AQUA, 2, 'stroke-dasharray="5 5"'); fy = lambda v: 340 - v * 130
    f.arrow(a, 150, zx, 150, INK, 1.5, 7); f.text((a + zx) / 2, 165, f'θ h', 14, INK, 'middle')
    for v in (0, .5, 1): f.line(X, fy(v), X + W, fy(v), '#26343c', 1); f.text(X - 8, fy(v) + 4, f'{v:g}', 12.5, DIM, 'end')
    f.path([(X, fy(.97)), (a, fy(fc)), (b, fy(fn)), (X + W, fy(.05))], BLUE, 2.5); f.dot(a, fy(fc), 5, BLUE, BG, 2); f.dot(b, fy(fn), 5, BLUE, BG, 2); f.dot(zx, fy(.5), 6, AQUA, BG, 2)
    f.text(a - 6, fy(fc) - 12, f'φ = {fc}', 13.5, INK, 'middle'); f.text(b + 8, fy(fn) - 12, f'φ = {fn}', 13.5, INK); f.text(zx + 10, fy(.5) - 10, 'surface: φ = 0.5', 13.5, INK); f.text(X - 20, 194, 'fill fraction φ', 13, DIM)
    f.lines(X - 20, 392, [f'Here θ = (0.86 − 0.5) / (0.86 − 0.18) = {th:.2f}. Pressure is zero', 'at the dashed line, not at the centre of the air cell.'], 13.5); f.save()

def redblack():
    f = Fig('red-black', 960, 330, 'Red-black over-relaxation'); s = 40
    for k, (X, t) in enumerate([(40, 'Half sweep 1: red cells'), (350, 'Half sweep 2: black cells')]):
        f.text(X, 44, t, 16, weight=600)
        for j in range(6):
            for i in range(6): red = (i + j) % 2 == 0; f.rect(X + i * s, 66 + j * s, s, s, ('#7a3a1b' if red else '#243640') if (red != bool(k)) else ('#3a2a22' if red else '#1a262d'), LINE, 0, 1)
        i, j = (2, 2) if not k else (3, 2); cx, cy = X + (i + .5) * s, 66 + (j + .5) * s
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)): f.arrow(cx + dx * s * .95, cy + dy * s * .95, cx + dx * 12, cy + dy * 12, INK, 2, 8)
        f.dot(cx, cy, 7, AQUA)
    f.lines(660, 92, ['A cell only reads its neighbours,', 'and those all have the other', 'colour. So every cell of one colour', 'can be updated at the same time,', 'without conflicts and always with', 'the same result.', '', 'In 3D: colour = (i + j + k) mod 2,', 'and six neighbours.'], 14.5, INK, step=23); f.save()

def waves():
    f = Fig('waves', 960, 430, 'Incoming surge and forcing band'); f.text(40, 44, 'One surge passing a fixed point', 16, weight=600); X = f.axes(80, 92, 380, 260, (-6, 8), (-.4, 1), (-6, -4, -2, 0, 2, 4, 6, 8), (-.4, 0, .4, .8), 'time since the crest, in widths w', 'height / amplitude')
    sech2 = lambda x: 1 / math.cosh(x) ** 2; pts = [(-6 + 14 * i / 280) for i in range(281)]; f.path([(X[0](t), X[1](sech2(t) - .30 * sech2((t + 2.6) / 1.5) - .15 * sech2((t - 3) / 1.6))) for t in pts], BLUE, 2.5)
    f.text(X[0](.75), X[1](.86), 'steep crest', 13.5); f.text(X[0](-2.6), X[1](-.36), 'water draws back first', 13.5, INK, 'middle'); f.text(X[0](4.6), X[1](-.25), 'shallow trough', 13.5, INK, 'middle')
    S = 180; x0, y0 = 530, 78; W, H = 2.076 * S, 1.74 * S; f.text(530, 44, 'The solver box from above', 16, weight=600); f.rect(x0, y0, W, H, CARD, LINE, 0)
    Y = lambda y: y0 + H - y * S
    for i in range(24): # band strength, darkest at the edge
        a = i / 24 * .24; f.add(f'<rect x="{x0}" y="{Y(a + .01):.1f}" width="{W:.1f}" height="{.01 * S + .5:.1f}" fill="{BLUE}" fill-opacity="{.6 * smooth(.24, .05, a):.3f}"/>')
        b = 2.076 - .20 + i / 24 * .20; f.add(f'<rect x="{x0 + b * S:.1f}" y="{y0}" width="{.20 / 24 * S + .3:.1f}" height="{H - .24 * S:.1f}" fill="{BLUE}" fill-opacity="{.6 * smooth(1.876, 2.026, b):.3f}"/>')
    ax, ay = x0 + 1.5 * S, Y(.12)
    for k in (-.55, 0, .35): f.arrow(ax + k * S, ay, ax + (k - .42 * .42) * S, ay - .907 * .42 * S, INK, 2.5, 10)
    f.text(x0 + .42 * S, Y(.75), 'free simulation', 15, INK, 'middle'); f.text(x0 + .62 * S, Y(.09), 'forcing band', 14, INK, 'middle'); f.text(x0 + W / 2, y0 + H + 24, '2.076 m × 1.74 m; still water level 0.34 m above the floor', 13, DIM, 'middle'); f.save()

def lifecycle():
    f = Fig('whitewater-lifecycle', 960, 560, 'Life of a whitewater particle')
    f.box(330, 22, 300, 70, 'Born from trapped air', ['near the surface, in fast, colliding water'], INK)
    def node(x, y, w, h, c, name, rows):
        f.rect(x, y, w, h, CARD, c, 12, 2); f.text(x + w / 2, y + 30, name, 18, INK, 'middle', 600); f.lines(x + w / 2, y + 54, rows, 13.5, DIM, 'middle', 19)
    node(40, 200, 250, 132, ORANGE, 'Spray', ['in the air: φ < 0.10', 'flies freely, slowed by air', 'life runs at 0.3'])
    node(355, 200, 250, 132, AQUA, 'Foam', ['at the surface', 'carried, swirled, held together', 'life runs at 0.65 to 1.5 (or 9)'])
    node(670, 200, 250, 132, BLUE, 'Bubble', ['under water: φ ≥ 0.80', 'carried, and rises on its own', 'life runs at 0.12'])
    f.arrow(400, 93, 190, 198, INK, 2, 10); f.arrow(480, 93, 480, 198, INK, 2, 10); f.text(206, 128, 'thin, fast water:', 13.5, DIM, 'middle'); f.text(206, 146, 'up to 46 % of births', 13.5, DIM, 'middle'); f.text(494, 150, 'the rest, up to 9 cm deep', 13.5, DIM)
    f.arrow(291, 246, 353, 246, ORANGE, 2.5, 10); f.text(322, 236, 'lands', 13, DIM, 'middle'); f.arrow(354, 286, 293, 286, AQUA, 2.5, 10); f.text(322, 306, 'thrown', 13, DIM, 'middle')
    f.arrow(606, 246, 668, 246, AQUA, 2.5, 10); f.text(637, 236, 'buried', 13, DIM, 'middle'); f.arrow(669, 286, 608, 286, BLUE, 2.5, 10); f.text(637, 306, 'rises', 13, DIM, 'middle')
    f.arrow(165, 333, 165, 392, DIM, 2, 9); f.lines(165, 412, ['hits rock: gone', 'lands: at most 0.35 life left'], 13.5, INK, 'middle'); f.arrow(480, 333, 480, 392, DIM, 2, 9); f.lines(480, 412, ['pops, drains or tears', 'when its life is used up'], 13.5, INK, 'middle'); f.arrow(795, 333, 795, 392, DIM, 2, 9); f.lines(795, 412, ['few die here: most', 'come up and become foam'], 13.5, INK, 'middle')
    f.rect(40, 462, 880, 76, CARD, LINE, 10); f.text(60, 492, 'A particle is not told what it is.', 15, INK, weight=600); f.text(60, 517, 'Its kind is worked out again at each update from the fill fraction φ around it, so one particle can be a bubble, then foam, then spray.', 13.5, DIM); f.save()

def emission():
    f = Fig('emission', 960, 620, 'How the birth rate is found'); W = 280
    for k, (t, c, sub) in enumerate([('Squeeze', 'weight 2.6', 'streams run into each other'), ('Shear', 'weight 0.8', 'one layer slides over another'), ('Spin', 'weight 0.5', 'a crest tumbles')]):
        X = 30 + k * 310; f.rect(X, 24, W, 214, CARD, LINE, 12); f.text(X + 18, 54, t, 17, weight=600); f.text(X + W - 18, 54, c, 13.5, DIM, 'end'); cx, cy = X + W / 2, 132
        if k == 0:
            for d in (-24, 0, 24): f.arrow(cx - 92, cy + d, cx - 16, cy + d, BLUE, 3, 10); f.arrow(cx + 92, cy + d, cx + 16, cy + d, BLUE, 3, 10)
            f.dot(cx, cy, 7, AQUA)
        elif k == 1:
            for d, l in ((-30, 86), (-10, 30), (10, -30), (30, -86)): f.arrow(cx - l / 2, cy + d, cx + l / 2, cy + d, BLUE, 3, 10)
        else:
            for a in range(4):
                A = a * math.pi / 2; x, y = cx + 40 * math.cos(A), cy + 40 * math.sin(A); f.arrow(x + 24 * math.sin(A), y - 24 * math.cos(A), x - 24 * math.sin(A), y + 24 * math.cos(A), BLUE, 3, 10)
            f.dot(cx, cy, 7, AQUA)
        f.text(cx, 216, sub, 14, DIM, 'middle')
    f.text(40, 284, 'Turbulence switch', 16, weight=600); a = f.axes(80, 326, 370, 206, (0, .7), (0, 1), (0, .1, .2, .3, .4, .5, .6, .7), (0, .5, 1), 'velocity difference D across a cell (m/s)', 'factor'); p = [i * .7 / 200 for i in range(201)]
    f.path([(a[0](x), a[1](smooth(.06, .40, x))) for x in p], AQUA, 2.5); f.path([(a[0](x), a[1](smooth(.10, .60, x))) for x in p], ORANGE, 2.5); f.text(a[0](.262), a[1](.80), 'birth rate', 13.5, INK, 'end'); f.text(a[0](.42), a[1](.52), 'crash strength F', 13.5)
    f.text(530, 284, 'Speed switch', 16, weight=600); b = f.axes(570, 326, 350, 206, (0, 2.4), (0, 1), (0, .4, .8, 1.2, 1.6, 2, 2.4), (0, .5, 1), 'speed of the water (m/s)', 'factor'); p = [i * 2.4 / 200 for i in range(201)]
    f.path([(b[0](x), b[1](smooth(.15, 1.2, x))) for x in p], AQUA, 2.5); f.path([(b[0](x), b[1](smooth(.3, 2.0, x))) for x in p], ORANGE, 2.5); f.text(b[0](.72), b[1](.80), 'birth rate', 13.5, INK, 'end'); f.text(b[0](1.36), b[1](.52), 'crash strength F', 13.5)
    f.text(480, 604, 'Rate and strength are each the product of their two factors, one from each plot.', 13.5, DIM, 'middle'); f.save()

def cohesion():
    f = Fig('foam-cohesion', 960, 400, 'Foam cohesion'); f.text(40, 44, 'Potential in an evenly covered area', 16, weight=600); a = f.axes(90, 92, 390, 230, (0, 1.6), (-1.5, 6), (0, .35, .8, 1.2, 1.6), (0, 2, 4, 6), 'foam cover r (1 = one closed layer)', 'potential U (10⁻⁴ m²/s)')
    U = lambda r: (7.5e-4 * max(r - .35, 0) * .88 + 1.3e-3 * min(r * r, 9) * .12 - 4e-4 * min(r, 1.6)) * 1e4
    f.path([(a[0](i * .01), a[1](U(i * .01))) for i in range(161)], AQUA, 2.5); f.dot(a[0](.35), a[1](U(.35)), 6, AQUA, BG, 2); f.line(a[0](.35), 92, a[0](.35), 322, DIM, 1, 'stroke-dasharray="4 5"')
    f.text(a[0](.175), 112, 'draws', 13.5, INK, 'middle'); f.text(a[0](.175), 130, 'together', 13.5, INK, 'middle'); f.text(a[0](.62), 112, 'spreads out', 13.5, INK, 'middle')
    for k, (y, t, r) in enumerate([(92, 'Thin foam', 'gathers into patches'), (222, 'Crowded foam', 'pushes itself apart')]):
        X = 540; f.rect(X, y, 380, 110, CARD, LINE, 10); f.text(X + 18, y + 30, t, 15, weight=600); f.text(X + 18, y + 52, r, 13.5, DIM); cx, cy = X + 285, y + 55
        for i in range(8):
            A = i * math.pi / 4 + .2; R0, R1 = (46, 30) if not k else (22, 40); x, yy = math.cos(A), math.sin(A); f.dot(cx + x * R0, cy + yy * R0, 4.5, AQUA); f.arrow(cx + x * (R0 + (-7 if not k else 7)), cy + yy * (R0 + (-7 if not k else 7)), cx + x * (R1 - 8 if not k else R1 + 7), cy + yy * (R1 - 8 if not k else R1 + 7), INK, 1.8, 7)
        if k:
            for i in range(5): f.dot(cx + 9 * math.cos(i * 1.257), cy + 9 * math.sin(i * 1.257), 4.5, AQUA)
    f.text(540, 364, 'Foam slides down the slope of U, at most 0.32 m/s.', 13.5, DIM); f.save()

def lifetime():
    f = Fig('foam-lifetime', 960, 390, 'How long foam lasts'); a = f.axes(90, 70, 600, 250, (0, 20), (0, 100), (0, 4, 8, 12, 16, 20), (0, 25, 50, 75, 100), 'simulated seconds at the surface', 'foam still alive (%)')
    def alive(t, A, k): x = (k * t - .25) / A; return 100 if x <= 0 else max(0, 100 * (1 - (1 - math.exp(-x)) / .95)) if x < 3 else 0
    for A, k, c, name, at in [(1.4, 1.5, BLUE, 'gentle ripple, loose foam', 2.3), (6.4, 1.5, ORANGE, 'hard crash, loose foam', 7), (6.4, .65, AQUA, 'hard crash, thick foam', 11)]:
        f.path([(a[0](i * .05), a[1](alive(i * .05, A, k))) for i in range(401)], c, 2.5); f.dot(a[0](at), a[1](alive(at, A, k)), 5, c, BG, 2); f.text(a[0](at) + 10, a[1](alive(at, A, k)) + (4 if at < 3 else -8), name, 14)
        lo, hi = 0, 40
        for _ in range(50):
            m = (lo + hi) / 2; lo, hi = (m, hi) if alive(m, A, k) > 50 else (lo, m)
        print(f'{name}: half gone after {lo:.2f} s')
    f.lines(715, 110, ['Two things decide:', '', 'how hard the crash was,', 'which sets the life at birth,', '', 'and whether the foam is part', 'of a thick raft, which sets', 'how fast it is used up.'], 14, INK, step=22); f.save()

def surface():
    f = Fig('surface', 960, 400, 'From particles to a surface'); random.seed(3); n, s = 18, 15; hgt = lambda x: 10 + 2.4 * math.sin(x * .42) + 1.2 * math.sin(x * .9 + 1); P = []
    for i in range(n):
        for j in range(n):
            x, y = i + random.random(), j + random.random()
            if y < hgt(x): P.append((x, y))
    P.append((13.4, 15.2)); R2 = 6.25; D = [[sum(max(0, 1 - ((i + .5 - x) ** 2 + (j + .5 - y) ** 2) / R2) ** 3 for x, y in P) / (math.pi * R2 / 4) for i in range(n)] for j in range(n)]
    def blur(d): return [[d[j][i] if i in (0, n - 1) or j in (0, n - 1) else .4 * d[j][i] + .6 * (d[j][i - 1] + d[j][i + 1] + d[j - 1][i] + d[j + 1][i]) / 4 for i in range(n)] for j in range(n)]
    D = [[min(v, 1) for v in r] for r in D]; E = blur(blur(D)); y0 = 76; Y = lambda y: y0 + (n - y) * s
    for k, t in enumerate(['1. Particles', '2. Density on a fine grid', '3. Smoothed; surface at 0.36']):
        X = 40 + k * 306; f.text(X, 50, t, 16, weight=600); f.rect(X, y0, n * s, n * s, CARD, LINE, 0)
        if k:
            for j in range(n):
                for i in range(n):
                    v = (D if k == 1 else E)[j][i]
                    if v > .02: f.add(f'<rect x="{X + i * s}" y="{Y(j + 1)}" width="{s}" height="{s}" fill="{BLUE}" fill-opacity="{v * .75:.2f}"/>')
        else:
            for x, y in P: f.dot(X + x * s, Y(y), 2.4, BLUE)
            f.dot(X + 13.4 * s, Y(15.2), 2.5 * s, 'none', AQUA, 1.5); f.text(X + 13.4 * s - 44, Y(15.2) - 24, 'reach', 13, INK, 'end')
        if k == 2:
            for j in range(n - 1):
                for i in range(n - 1): # marching squares
                    c = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]; q = []
                    for a in range(4):
                        (xa, ya), (xb, yb) = c[a], c[(a + 1) % 4]; va, vb = E[ya][xa] - .36, E[yb][xb] - .36
                        if (va > 0) != (vb > 0): t_ = va / (va - vb); q.append((X + (xa + .5 + t_ * (xb - xa)) * s, Y(ya + .5 + t_ * (yb - ya))))
                    for a in range(0, len(q) - 1, 2): f.line(*q[a], *q[a + 1], AQUA, 3, 'stroke-linecap="round"')
    f.text(40, 378, 'A 2D version of the same steps. The lone particle disappears from the surface; it is drawn as a droplet instead.', 13.5, DIM); f.save()

def dome():
    f = Fig('bubble-dome', 960, 350, 'A bubble resting in the water'); R = 92; cx, wy = 250, 160; cy = wy + .22 * R; f.rect(40, 30, 420, 290, CARD, LINE, 12); f.add(f'<path d="M41,{wy}H459V308a11,11 0 0 1 -11,11H52a11,11 0 0 1 -11,-11Z" fill="{BLUE}" fill-opacity="0.25"/>')
    dx = math.sqrt(R * R - (.22 * R) ** 2); f.dot(cx, cy, R, 'none', DIM, 1.5, 'stroke-dasharray="5 5"'); f.add(f'<path d="M{cx - dx:.1f},{wy}A{R},{R} 0 0 1 {cx + dx:.1f},{wy}" fill="{AQUA}" fill-opacity="0.25" stroke="{AQUA}" stroke-width="3"/>'); f.line(41, wy, 459, wy, BLUE, 2)
    f.dot(cx, cy, 4, INK); f.arrow(cx, cy, cx + R * math.cos(.5), cy + R * math.sin(.5), INK, 1.8, 8); f.text(cx + 38, cy + 42, 'r', 15); f.line(cx - 40, wy, cx - 40, cy, INK, 1.8); f.line(cx - 45, cy, cx - 35, cy, INK, 1.8); f.text(cx - 48, wy + 19, '0.22 r', 14, INK, 'end'); f.text(56, wy - 10, 'water surface', 13.5, DIM); f.text(cx, 306, 'hidden by the water in front', 13.5, DIM, 'middle')
    share = (1 - .22) / 2; f.lines(500, 74, ['The sphere is real, not a drawn half circle.', '', 'Its centre sits 0.22 r below the water, measured along', 'the local slope, so it tilts with the wave.', '', f'The part above the water is a cap 0.78 r high,', f'{share * 100:.0f} % of the sphere\'s area.', '', 'A depth buffer decides which of two neighbours is in', 'front, so crowded bubbles meet in clean creases.'], 15, INK, step=23); f.save()

def interface():
    f = Fig('solver-interface', 960, 470, 'One contract, two solvers')
    f.rect(30, 30, 430, 176, 'none', BLUE, 12, 2); f.text(50, 62, 'PIC / APIC', 18, weight=600); f.text(440, 62, 'default', 14, DIM, 'end'); f.lines(50, 92, ['particles carry velocity and its gradient', 'pressure is solved on a grid', 'gradient: comes free with the transfer', 'fill and grid velocity: already there'], 14.5, INK, step=24)
    f.rect(500, 30, 430, 176, 'none', AQUA, 12, 2); f.text(520, 62, 'SPH', 18, weight=600); f.text(910, 62, '?solver=sph', 14, DIM, 'end'); f.lines(520, 92, ['particles carry velocity and density', 'pressure is solved between neighbours', 'gradient: read back from the grid', 'fill and grid velocity: two extra splats'], 14.5, INK, step=24)
    f.arrow(245, 207, 245, 248, INK, 2, 10); f.arrow(715, 207, 715, 248, INK, 2, 10); f.rect(30, 250, 900, 88, CARD, INK, 12, 2); f.text(480, 280, 'The contract', 17, INK, 'middle', 600); f.text(480, 303, 'positions  ·  velocities  ·  velocity gradients', 14.5, DIM, 'middle'); f.text(480, 324, 'cell counts  ·  fill fraction  ·  grid velocity with validity bits', 14.5, DIM, 'middle')
    for x, t, c, s in [(30, 'Whitewater', AQUA, 'spray, foam, bubbles'), (340, 'Surface', ORANGE, 'density, smoothing, ray march'), (650, 'Views', DIM, 'Beauty, Clay, Particles ...')]: f.arrow(x + 140, 339, x + 140, 376, INK, 2, 10); f.box(x, 378, 280, 70, t, [s], c)
    f.save()

# ---- SPH ----
SPH_R = .8575 # reach in cells
SPH_V = .125 / SPH_R ** 3 # volume of a particle at rest over the cube of the reach

def sph_idea():
    f = Fig('sph-idea', 960, 420, 'Two ways to find the pressure'); s = 76; random.seed(5)
    pts = [((i + .5 + random.uniform(-.13, .13)) * .5, (j + .5 + random.uniform(-.13, .13)) * .5) for j in range(6) for i in range(8)]
    for k, (X, t, sub) in enumerate([(40, 'PIC / APIC: ask the grid', BLUE), (516, 'SPH: ask the neighbours', AQUA)]):
        x0, y0 = X + 48, 70; f.text(X, 42, t, 18, weight=600)
        if k == 0:
            for j in range(3):
                for i in range(4): f.rect(x0 + i * s, y0 + j * s, s, s, CARD, LINE, 0)
            for x, y in pts: f.dot(x0 + x * s, y0 + y * s, 4, AQUA, extra='fill-opacity="0.55"')
            for j in range(3):
                for i in range(4): f.dot(x0 + (i + .5) * s, y0 + (j + .5) * s, 6, INK)
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)): f.arrow(x0 + (1.5 + dx * .86) * s, y0 + (1.5 + dy * .86) * s, x0 + (1.5 + dx * .16) * s, y0 + (1.5 + dy * .16) * s, BLUE, 3, 10)
            f.lines(X, 334, ['Particles are averaged onto cells. One pressure per cell', '(white) is solved so that no cell gains or loses water,', 'and all cells have to agree with each other.'], 14.5, INK, step=23)
        else:
            f.rect(x0, y0, 4 * s, 3 * s, CARD, LINE, 0); c = min(range(len(pts)), key=lambda i: math.dist(pts[i], (2, 1.5))); cx, cy = x0 + pts[c][0] * s, y0 + pts[c][1] * s
            f.dot(cx, cy, SPH_R * s, AQUA, AQUA, 2, 'fill-opacity="0.12"')
            for i, (x, y) in enumerate(pts):
                px, py = x0 + x * s, y0 + y * s; d = math.dist(pts[i], pts[c])
                if i != c and d < SPH_R:
                    q = d / SPH_R; l = 6 + 30 * (1 - q); ux, uy = (cx - px) / (d * s), (cy - py) / (d * s); f.dot(px, py, 5, AQUA); f.arrow(px + ux * 7, py + uy * 7, px + ux * (7 + l), py + uy * (7 + l), INK, 2, 7)
                elif i != c: f.dot(px, py, 4, DIM, extra='fill-opacity="0.5"')
            f.dot(cx, cy, 7, ORANGE); f.line(cx + SPH_R * s * .71, cy - SPH_R * s * .71, x0 + 4.08 * s, y0 - .12 * s, DIM, 1); f.text(x0 + 4.13 * s, y0 - .1 * s, 'reach R', 14)
            f.lines(X, 334, ['Every particle within reach adds to the density. Where', 'it is too high, particles push each other away, and', 'closer ones push harder. Nobody asks further than R.'], 14.5, INK, step=23)
    f.save()

def sph_kernels():
    f = Fig('sph-density', 960, 440, 'What one neighbour adds, and the pressure that follows'); f.text(40, 40, 'What one neighbour adds to the density', 16, weight=600)
    X, Y = f.axes(80, 90, 350, 250, (0, 1), (0, 1), (0, .2, .4, .6, .8, 1), (0, .25, .5, .75, 1), 'q = distance / R', 'share of the density of water')
    qs = [i / 100 for i in range(101)]; far = lambda q: 2.3873 * SPH_V / 1.06 * (1 - q) ** 2; near = lambda q: 4.7746 * SPH_V * (1 - q) ** 3
    q0 = .5 / SPH_R; f.line(X(q0), Y(0), X(q0), Y(.62), DIM, 1, 'stroke-dasharray="4 5"'); f.text(X(q0), Y(.70), 'next particle', 13, DIM, 'middle'); f.text(X(q0), Y(.645), 'at rest', 13, DIM, 'middle')
    f.path([(X(q), Y(far(q))) for q in qs], BLUE, 2.5); f.path([(X(q), Y(near(q))) for q in qs], ORANGE, 2.5)
    f.line(X(.10), Y(.86), X(.16), Y(.86), ORANGE, 3); f.text(X(.18), Y(.845), 'near density: only counts close ones', 13.5); f.line(X(.10), Y(.79), X(.16), Y(.79), BLUE, 3); f.text(X(.18), Y(.775), 'density', 13.5)
    f.lines(40, 408, [f'At the spacing of still water the density gets {far(q0):.3f} per', f'neighbour, the near density {near(q0):.3f}. At a touch it is {far(0):.2f} and {near(0):.2f}.'], 13.5)
    f.text(520, 40, 'Pressure from the density, at c = 5 m/s', 16, weight=600); X, Y = f.axes(560, 90, 360, 250, (.8, 1.2), (-5, 5), (.8, .9, 1, 1.1, 1.2), (-5, -2.5, 0, 2.5, 5), 'density, relative to water at rest', 'pressure / density of water (m²/s²)')
    f.path([(X(.8), Y(-5)), (X(1), Y(0))], DIM, 1.5, extra='stroke-dasharray="5 5"'); f.path([(X(.8), Y(-.25)), (X(1), Y(0)), (X(1.2), Y(5))], AQUA, 2.5)
    f.text(X(.815), Y(.45), '5 % of the pull is kept', 13.5); f.text(X(.905), Y(-3.3), 'the full pull would tear', 13, DIM); f.text(X(.905), Y(-4.05), 'splashes into clumps', 13, DIM)
    r = 1 + 9.81 * .3 / 25; f.dot(X(r), Y(25 * (r - 1)), 6, AQUA, BG, 2); f.text(X(r) - 14, Y(25 * (r - 1)) - 22, '30 cm of water', 13.5, INK, 'end'); f.text(X(r) - 14, Y(25 * (r - 1)) - 5, f'on top: {(r - 1) * 100:.0f} % denser', 13.5, INK, 'end')
    f.lines(520, 408, ['Pressure and density hang together like the two ends of a spring.', 'To hold up the water above, a particle has to be squeezed a little.'], 13.5); f.save()

def sph_neighbours():
    f = Fig('sph-neighbours', 960, 520, 'Finding the neighbours'); s = 74; px, py, pz = .70, .30, .5; random.seed(8); READ = '#17463f'
    gap = lambda v, c: max(c - v, 0, v - c - 1)
    def cells(i, j):
        left = SPH_R ** 2 - gap(px, i) ** 2 - gap(py, j) ** 2
        if left <= 0: return []
        r = math.sqrt(left); return list(range(math.floor(pz - r), math.floor(pz + r) + 1))
    cols = [(i, j) for j in (-1, 0, 1) for i in (-1, 0, 1)]
    f.text(40, 40, '1. From above: 3 × 3 columns', 16, weight=600); x0, y0 = 40 + s, 62 + s # cell (0, 0)
    for i, j in cols: f.rect(x0 + i * s, y0 - j * s, s, s, READ if cells(i, j) else CARD, LINE, 0); f.text(x0 + i * s + 8, y0 - j * s + 18, 'ABCDEFGHI'[cols.index((i, j))], 13, INK if cells(i, j) else DIM, weight=600)
    cx, cy = x0 + px * s, y0 + (1 - py) * s; f.dot(cx, cy, SPH_R * s, 'none', AQUA, 2); f.dot(cx, cy, 6, ORANGE)
    out = 'ABCDEFGHI'[[bool(cells(i, j)) for i, j in cols].index(False)]; f.lines(40, 314, [f'The circle of radius R misses', f'column {out}, which is skipped.'], 14)
    f.text(330, 40, '2. From the side: D, E and F', 16, weight=600); x1, y1 = 330 + s, 62 + s
    for i in (-1, 0, 1):
        for k in (-1, 0, 1): f.rect(x1 + i * s, y1 - k * s, s, s, READ if k in cells(i, 0) else CARD, LINE, 0)
        f.text(x1 + i * s + 8, y1 - s + 18, 'DEF'[i + 1], 13, INK, weight=600)
    f.dot(x1 + px * s, y1 + (1 - pz) * s, SPH_R * s, 'none', AQUA, 2); f.dot(x1 + px * s, y1 + (1 - pz) * s, 6, ORANGE); f.lines(330, 314, ['Of each column, only cells that', 'the sphere touches are read.'], 14)
    n = sum(len(cells(i, j)) for i, j in cols)
    f.lines(620, 84, ['Particles sit half a cell apart, so a', 'full cell holds 8 of them.', '', '27 cells hold about 216 particles, but', f'only about {4 / 3 * math.pi * SPH_R ** 3 * 8:.0f} are within reach.', '', f'Here {n} of the 27 cells are read.', '', 'Cells smaller than R would fit more', 'tightly, but there would be more of', 'them to look up.'], 14.5, INK, step=22)
    f.text(40, 390, '3. In memory: cells of a column follow each other, so each column is one stretch', 16, weight=600); w = 880 / (9 * 3 + 8 * 1.1); x = 40
    for a, (i, j) in enumerate(cols):
        for k in (-1, 0, 1):
            on = k in cells(i, j); f.rect(x, 410, w, 40, READ if on else CARD, AQUA if on else LINE, 0, 1)
            for _ in range(8): f.dot(x + random.uniform(4, w - 4), 410 + random.uniform(5, 35), 2, AQUA if on else LINE)
            x += w
        f.text(x - 1.5 * w, 470, 'ABCDEFGHI'[a], 13, INK if cells(i, j) else DIM, 'middle', 600)
        if a < 8: f.text(x + .55 * w, 434, '…', 15, DIM, 'middle'); x += 1.1 * w
    f.text(40, 500, 'Dots are particles. Two numbers, the start and the end, are all it takes to read a stretch.', 13.5, DIM); f.save()

def sph_wall():
    f = Fig('sph-wall', 960, 420, 'The part that is missing at a wall'); random.seed(3); f.text(40, 40, 'Rock holds no particles', 16, weight=600); x0, y0, W, H = 40, 62, 400, 262; R = 104; d = .45 * R; wy = y0 + 186
    f.add(f'<clipPath id="w"><rect x="{x0}" y="{y0}" width="{W}" height="{H}"/></clipPath>'); f.rect(x0, y0, W, H, CARD, LINE, 0); f.rect(x0, wy, W, H - 186, ROCK, 'none', 0, 0); cx, cy = x0 + 170, wy - d
    a = math.asin(d / R); arc = [(cx + R * math.cos(t), cy + R * math.sin(t)) for t in [a + (math.pi - 2 * a) * i / 40 for i in range(41)]]
    sp = R / 1.715
    for j in range(5):
        for i in range(8):
            x, y = x0 + 14 + i * sp + random.uniform(-6, 6), wy - 13 - j * sp * .82 + random.uniform(-5, 5)
            if y > y0 + 6 and math.dist((x, y), (cx, cy)) > 24 and x < x0 + W - 6: f.dot(x, y, 4.5, AQUA if math.dist((x, y), (cx, cy)) < R else DIM, extra='' if math.dist((x, y), (cx, cy)) < R else 'fill-opacity="0.5"')
    f.dot(cx, cy, R, 'none', AQUA, 2); f.path(arc, ORANGE, 2, ORANGE, 'fill-opacity="0.45"', True); f.dot(cx, cy, 7, INK); f.arrow(cx, cy, cx, wy, INK, 2, 8); f.text(cx + 9, cy + d / 2 + 5, 'd', 15, weight=600); f.text(x0 + W - 12, wy + 28, 'rock', 15, INK, 'end')
    f.lines(40, 354, ['Orange: the part of the sphere without particles. Left out, water', 'at the wall seems too thin, has no pressure and is squeezed', 'flat. So its share is added, as if there were water at rest.'], 14, INK, step=22)
    f.text(520, 40, 'What the wall adds', 16, weight=600); X, Y = f.axes(560, 90, 350, 250, (0, 1), (0, .5), (0, .2, .4, .6, .8, 1), (0, .1, .2, .3, .4, .5), 'q = distance to the wall / R', 'share of the density of water')
    far = lambda q: 15 * (1 / 30 - q / 12 + q ** 3 * (1 / 6 - q / 6 + q * q / 20)); near = lambda q: 30 * (1 / 60 - q / 20 + q ** 3 * (1 / 6 - q / 4 + q * q * (.15 - q / 30)))
    qs = [i / 100 for i in range(101)]; f.path([(X(q), Y(far(q))) for q in qs], BLUE, 2.5); f.path([(X(q), Y(near(q))) for q in qs], ORANGE, 2.5); f.dot(X(.45), Y(far(.45)), 6, BLUE, BG, 2); f.text(X(.45) + 10, Y(far(.45)) - 10, f'left picture: {far(.45):.2f}', 13.5)
    f.line(X(.42), Y(.44), X(.48), Y(.44), BLUE, 3); f.text(X(.50), Y(.432), 'to the density', 13.5); f.line(X(.42), Y(.40), X(.48), Y(.40), ORANGE, 3); f.text(X(.50), Y(.392), 'to the near density', 13.5); f.save()

def sph_step():
    f = Fig('sph-step', 960, 500, 'One time step of the SPH solver'); f.rect(20, 20, 920, 200, 'none', AQUA, 12, 1.5); f.text(38, 48, 'Among the particles', 16, weight=600); f.text(922, 48, '4 to 6 substeps per step', 13, DIM, 'end')
    b = [('Forces', ['gravity, wave band,', 'pointer; look ahead']), ('Sort', ['by grid cell']), ('Density', ['neighbours', 'and wall']), ('Pressure', ['push, viscosity,', 'wall']), ('Move', ['new velocity,', 'then new place'])]
    for i, (t, s) in enumerate(b):
        x = 38 + i * 179; f.box(x, 66, 168, 92, t, s, AQUA)
        if i < 4: f.arrow(x + 168, 112, x + 179, 112)
    f.path([(838, 159), (838, 192), (122, 192)], DIM, 2); f.arrow(122, 192, 122, 159); f.text(480, 210, 'again, until the step is done', 13, DIM, 'middle')
    f.arrow(480, 221, 480, 250); f.rect(20, 252, 920, 146, 'none', BLUE, 12, 1.5); f.text(38, 280, 'Handing over to the grid', 16, weight=600); f.text(922, 280, 'once per step', 13, DIM, 'end')
    b = [('Splat', ['mass and momentum', 'to the cells']), ('Gradient', ['each particle reads', 'it from the grid']), ('Splat again', ['now with the gradient,', 'as in APIC']), ('Fill fraction', ['count, smoothed']), ('Gradient', ['once more, from', 'the sharper grid'])]
    for i, (t, s) in enumerate(b):
        x = 38 + i * 179; f.box(x, 296, 168, 86, t, s, BLUE)
        if i < 4: f.arrow(x + 168, 339, x + 179, 339)
    f.arrow(480, 399, 480, 422); f.rect(20, 424, 920, 58, CARD, LINE, 12); f.text(480, 449, 'The same shared state as with PIC / APIC', 15, INK, 'middle', 600); f.text(480, 470, 'whitewater, surface and views carry on from here', 13.5, DIM, 'middle'); f.save()

# Measured at Medium with default settings, every half second after a restart, without the wave band.
# Mean speed of the liquid particles in m/s, and foam particles in thousands.
MEASURED = {
    'PIC / APIC': (BLUE, [0, .29, .52, .39, .52, .58, .58, .42, .56, .66, .44, .38, .45, .41, .33, .37, .35, .32, .31, .32, .33, .31, .32, .36, .39], [0, 7, 36, 118, 136, 152, 194, 240, 197, 307, 306, 352, 396, 403, 349, 360, 351, 297, 286, 231, 211, 167, 216, 187, 134]),
    'SPH': (AQUA, [0, .21, .39, .27, .48, .54, .50, .42, .54, .68, .44, .29, .36, .28, .14, .24, .19, .12, .11, .16, .15, .14, .13, .23, .23], [0, 9, 10, 41, 58, 81, 140, 131, 120, 235, 237, 227, 236, 208, 148, 130, 97, 65, 43, 27, 19, 18, 15, 14, 24]),
}
def sph_compare():
    f = Fig('sph-compare', 960, 380, 'Both solvers over twelve seconds, measured')
    for k, (x, title, top, ticks, unit) in enumerate([(70, 'How fast the water moves', .8, (0, .2, .4, .6, .8), 'mean speed (m/s)'), (560, 'How much foam there is', 450, (0, 150, 300, 450), 'foam particles (thousands)')]):
        f.text(x - 30, 40, title, 16, weight=600); X, Y = f.axes(x, 90, 330, 230, (0, 12), (0, top), (0, 2, 4, 6, 8, 10, 12), ticks, 'simulated seconds after a restart', unit)
        for name, row in MEASURED.items(): f.path([(X(i / 2), Y(v)) for i, v in enumerate(row[k + 1])], row[0], 2.5)
        for name, at in zip(MEASURED, [((8.2, .41), (7.9, .05)), ((8.7, 325), (4.6, 100))][k]): f.text(X(at[0]), Y(at[1]), name, 14, MEASURED[name][0], weight=600)
    f.save()


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for draw in (pipeline, mac, transfer, window, boundaries, redblack, waves, lifecycle, emission, cohesion, lifetime, surface, dome, interface, sph_idea, sph_kernels, sph_neighbours, sph_wall, sph_step, sph_compare): draw()
