//! APIC free-surface liquid on a staggered grid with cut-cell rock boundaries, plus whitewater.
//! Array index = (j*nx + i)*nz + k (vertical columns contiguous). Face arrays store the lower face of each cell.
use crate::math::*; use crate::mg::*; use crate::terrain::*; use crate::waves::*;
use rayon::prelude::*;

#[derive(Clone, Copy)] #[repr(C)]
pub struct P { pub x: [f32; 3], pub v: [f32; 3], pub c: [[f32; 3]; 3], pub id: u32 }
#[derive(Clone, Copy, PartialEq, Debug)] #[repr(u8)]
pub enum Kind { Spray, Foam, Bubble }
#[derive(Clone, Copy)]
pub struct Dif { pub x: V3, pub v: V3, pub life: f32, pub r: f32, pub kind: Kind, pub id: u32 }

#[derive(Default, Clone, Copy, Debug)]
pub struct Stats { pub iters: usize, pub rel: f64, pub vmax: f32, pub impact: f32, pub steps: usize }

pub struct Sim {
    pub n: [usize; 3], pub dx: f32, pub t: f32, pub p: Vec<P>, tmp: Vec<P>, pub start: Vec<u32>,
    vel: [Vec<f32>; 3], mass: [Vec<f32>; 3], valid: [Vec<u8>; 3], fw: [Vec<f32>; 3],
    pub solid: Vec<f32>, open: Vec<f32>, pub fill: Vec<f32>, tmpf: Vec<f32>, flag: Vec<u8>, phi: Vec<f32>,
    mg: Mg, pub dif: Vec<Dif>, pub waves: Waves, step: u64, pub wet: Vec<f32>, pub wn: [usize; 3], pub st: Stats, pub prof: [f32; 7], pub lift: f32,
}
const PPC: f32 = 8.0;
const DEAD: f32 = -9.0;

impl Sim {
    #[inline(always)] fn ix(&self, i: usize, j: usize, k: usize) -> usize { (j * self.n[0] + i) * self.n[2] + k }
    fn st(&self) -> [usize; 3] { [self.n[2], self.n[0] * self.n[2], 1] }
    fn pos(&self, c: usize) -> V3 { let (k, r) = (c % self.n[2], c / self.n[2]); v3((r % self.n[0]) as f32, (r / self.n[0]) as f32, k as f32) * self.dx }

    pub fn new(dx: f32) -> Sim {
        let n = [(DOMAIN[0] / dx).round() as usize, (DOMAIN[1] / dx).round() as usize, (DOMAIN[2] / dx).round() as usize];
        let t = n[0] * n[1] * n[2]; let z = || vec![0f32; t]; let b = || vec![0u8; t];
        let wn = [n[0] / 2 + 1, n[1] / 2 + 1, n[2] / 2 + 1];
        let mut s = Sim { n, dx, t: 0.0, p: vec![], tmp: vec![], start: vec![0; t + 1], vel: [z(), z(), z()], mass: [z(), z(), z()], valid: [b(), b(), b()], fw: [z(), z(), z()],
            solid: z(), open: z(), fill: z(), tmpf: z(), flag: b(), phi: z(), mg: Mg::new(n), dif: vec![], waves: Waves::new(), step: 0, wet: vec![0.0; wn[0] * wn[1] * wn[2]], wn, st: Stats::default(), prof: [0.0; 7], lift: 0.0 };
        // Rock distance at cell corners -> open fraction of every face.
        let mut sd = z(); sd.par_iter_mut().enumerate().for_each(|(c, v)| *v = field(s.pos(c)));
        // The solver only sees rock features it can resolve: sub-cell pockets would trap liquid.
        let sv = s.st(); for _ in 0..2 { for q in sv { let a = sd.clone(); let l = a.len(); sd.par_iter_mut().enumerate().for_each(|(c, v)| if c >= q && c + q < l { *v = 0.25 * a[c - q] + 0.5 * a[c] + 0.25 * a[c + q]; }); } }
        let frac = |a: f32, b: f32| if a >= 0.0 && b >= 0.0 { 1.0 } else if a < 0.0 && b < 0.0 { 0.0 } else { a.max(b) / (a - b).abs() };
        let st = s.st();
        for ax in 0..3 {
            let (o1, o2) = (st[(ax + 1) % 3], st[(ax + 2) % 3]); let sd = &sd;
            s.fw[ax].par_iter_mut().enumerate().for_each(|(c, w)| {
                let g = |o: usize| *sd.get(c + o).unwrap_or(&-1.0);
                let (a, b, d, e) = (g(0), g(o1), g(o1 + o2), g(o2));
                *w = 0.25 * (frac(a, b) + frac(b, d) + frac(d, e) + frac(e, a));
                if *w < 0.06 { *w = 0.0; }
            });
        }
        s.solid = sd;
        let mut open = z();
        open.par_iter_mut().enumerate().for_each(|(c, o)| *o = smooth(-0.5, 0.5, s.tri(&s.solid, s.pos(c) + splat(dx * 0.5)) / dx));
        s.open = open;
        // Fill with still-ish water at t = start.
        s
    }
    pub fn init(&mut self, t0: f32) {
        self.t = t0; let [nx, ny, nz] = self.n; let dx = self.dx; let s = &*self;
        self.p = (1..ny - 1).into_par_iter().flat_map_iter(|j| {
            let mut r = Rng::new(j as u64); let mut out = vec![];
            for i in 1..nx - 1 { for k in 1..nz - 1 {
                let c = s.ix(i, j, k); if (k as f32) * dx > SEA + 0.15 { break; }
                if s.open[c] == 0.0 { continue; }
                s.seed(c, 8, &mut r, |p| { let (e, v) = s.waves.eval(p, t0); let b = Waves::band(p); (p.z < lerp(SEA, e, b), v * b) }, &mut out);
            } } out }).collect();
        // Old foam already drifting on the water: lacy filaments.
        self.dif = (0..(5.0e6 * (0.006 / dx).powi(2)) as u64).into_par_iter().filter_map(|a| {
            let mut r = Rng::new(a + 991); let x = v3(r.f() * DOMAIN[0], r.f() * DOMAIN[1], SEA);
            if field(x) < 0.0 || !lace(x, 0.0, r.f()) { return None; }
            Some(Dif { x, v: splat(0.0), life: 0.8 + 3.5 * r.f(), r: 0.42 + 0.45 * r.f(), kind: Kind::Foam, id: r.u() })
        }).collect();
        // Rock starts wet from earlier waves, with a ragged upper limit.
        let (wn, w) = (self.wn, dx * 2.0);
        self.wet.iter_mut().enumerate().for_each(|(c, o)| { let (k, q) = (c % wn[2], c / wn[2]); let p = v3((q % wn[0]) as f32, (q / wn[0]) as f32, k as f32) * w;
            *o = 0.95 * smooth(0.27, 0.10, p.z - SEA + 0.12 * fbm(p * 5.0, 3)); });
    }
    fn seed(&self, c: usize, m: usize, r: &mut Rng, f: impl Fn(V3) -> (bool, V3), out: &mut Vec<P>) {
        let o = self.pos(c);
        for q in 0..m {
            let p = o + v3((q & 1) as f32 + r.f(), (q >> 1 & 1) as f32 + r.f(), (q >> 2) as f32 + r.f()) * (0.5 * self.dx);
            let (ok, v) = f(p);
            if ok && self.tri(&self.solid, p) > 0.1 * self.dx { out.push(P { x: p.arr(), v: v.arr(), c: [[0.0; 3]; 3], id: r.u() }); }
        }
    }
    /// Trilinear sample of a corner-located array.
    #[inline] fn tri(&self, a: &[f32], p: V3) -> f32 {
        let q = p * (1.0 / self.dx); let c = |v: f32, n: usize| v.clamp(0.0, n as f32 - 1.001);
        let q = v3(c(q.x, self.n[0]), c(q.y, self.n[1]), c(q.z, self.n[2]));
        let (i, j, k) = (q.x as usize, q.y as usize, q.z as usize); let (x, y, z) = (q.x - i as f32, q.y - j as f32, q.z - k as f32);
        let o = self.ix(i, j, k); let [sx, sy, _] = self.st();
        let g = |o: usize| lerp(a[o], a[o + 1], z);
        lerp(lerp(g(o), g(o + sx), x), lerp(g(o + sy), g(o + sx + sy), x), y)
    }
    fn trig(&self, a: &[f32], p: V3) -> V3 {
        let h = self.dx * 0.7; let g = |d: V3| self.tri(a, p + d * h) - self.tri(a, p - d * h);
        v3(g(v3(1., 0., 0.)), g(v3(0., 1., 0.)), g(v3(0., 0., 1.))) * (0.5 / h)
    }
    /// Smoothed liquid fill fraction (cell-centred), ~0.5 at the surface.
    #[inline] pub fn fill_at(&self, p: V3) -> f32 { self.tri(&self.fill, p - splat(0.5 * self.dx)) }

    fn sort(&mut self) {
        let [nx, ny, nz] = self.n; let inv = 1.0 / self.dx; let row = nx * nz; let np = self.p.len();
        let ch = np / 64 + 1; let p = &self.p;
        let key = |q: &P| -> usize { let (i, j, k) = ((q.x[0] * inv) as i32, (q.x[1] * inv) as i32, (q.x[2] * inv) as i32);
            if q.x[0] <= DEAD || i < 1 || j < 1 || k < 1 || i >= nx as i32 - 1 || j >= ny as i32 - 1 || k >= nz as i32 - 1 { usize::MAX } else { (j as usize * nx + i as usize) * nz + k as usize } };
        let mut h: Vec<Vec<u32>> = p.par_chunks(ch).map(|c| { let mut h = vec![0u32; ny]; for q in c { let k = key(q); if k != usize::MAX { h[k / row] += 1; } } h }).collect();
        let mut rows = vec![0u32; ny + 1]; let mut s = 0u32;
        for j in 0..ny { rows[j] = s; for c in h.iter_mut() { let t = c[j]; c[j] = s; s += t; } } rows[ny] = s;
        let mut list: Vec<(u32, u32)> = Vec::with_capacity(s as usize); #[allow(clippy::uninit_vec)] unsafe { list.set_len(s as usize) };
        let lp = Ptr::of(&mut list);
        p.par_chunks(ch).zip(h.par_iter_mut()).enumerate().for_each(|(a, (c, h))| for (b, q) in c.iter().enumerate() {
            let k = key(q); if k != usize::MAX { let j = k / row; unsafe { *lp.at(h[j] as usize) = ((k % row) as u32, (a * ch + b) as u32); } h[j] += 1; } });
        self.tmp.clear(); self.tmp.reserve(s as usize); unsafe { self.tmp.set_len(s as usize) };
        let (tp, sp) = (Ptr::of(&mut self.tmp), Ptr::of(&mut self.start));
        (0..ny).into_par_iter().for_each(|j| unsafe {
            let (a, b) = (rows[j], rows[j + 1]); let st = sp.sl(j * row, row); st.fill(0);
            let l = &list[a as usize..b as usize];
            for e in l { st[e.0 as usize] += 1; }
            let mut s = a; for v in st.iter_mut() { let t = *v; *v = s; s += t; }
            for e in l { let d = &mut st[e.0 as usize]; *tp.at(*d as usize) = p[e.1 as usize]; *d += 1; }
            for q in (1..row).rev() { st[q] = st[q - 1]; } st[0] = a;
        });
        let l = self.start.len(); self.start[l - 1] = s;
        std::mem::swap(&mut self.p, &mut self.tmp);
    }
    #[inline(always)] pub fn count(&self, c: usize) -> u32 { self.start[c + 1] - self.start[c] }

    fn build_fill(&mut self) {
        let st = self.st(); let nz = self.n[2]; let start = &self.start; let open = &self.open;
        self.tmpf.par_chunks_mut(nz).enumerate().for_each(|(c, o)| for k in 0..nz { let i = c * nz + k; let m = (start[i + 1] - start[i]) as f32 / PPC; o[k] = m.min(2.0) + if open[i] < 0.5 { 0.5 * (1.0 - open[i]) } else { 0.0 }; });
        let t = self.tmpf.len();
        for s in st {
            let a = &self.tmpf;
            self.fill.par_chunks_mut(nz).enumerate().for_each(|(c, o)| { let b = c * nz; if b < s || b + nz + s > t { o.copy_from_slice(&a[b..b + nz]); return; }
                let (l, m, r) = (&a[b - s..b - s + nz], &a[b..b + nz], &a[b + s..b + s + nz]); for k in 0..nz { o[k] = 0.25 * l[k] + 0.5 * m[k] + 0.25 * r[k]; } });
            std::mem::swap(&mut self.fill, &mut self.tmpf);
        }
        std::mem::swap(&mut self.fill, &mut self.tmpf);
    }
    fn p2g(&mut self) {
        for a in 0..3 { for v in [&mut self.vel[a], &mut self.mass[a]] { v.par_chunks_mut(1 << 16).for_each(|c| c.fill(0.0)); } }
        let [nx, ny, nz] = self.n; let inv = 1.0 / self.dx; let dx = self.dx; let row = nx * nz;
        let vp = [Ptr::of(&mut self.vel[0]), Ptr::of(&mut self.vel[1]), Ptr::of(&mut self.vel[2])]; let mp = [Ptr::of(&mut self.mass[0]), Ptr::of(&mut self.mass[1]), Ptr::of(&mut self.mass[2])];
        let (p, start) = (&self.p, &self.start);
        for col in 0..2 { (0..ny.div_ceil(4)).into_par_iter().filter(|s| s % 2 == col).for_each(|s| {
            let (a, b) = (start[s * 4 * row] as usize, start[((s * 4 + 4) * row).min(nx * ny * nz)] as usize);
            for q in &p[a..b] { for ax in 0..3 {
                let mut g = [q.x[0] * inv - 0.5, q.x[1] * inv - 0.5, q.x[2] * inv - 0.5]; g[ax] += 0.5;
                let i = [g[0] as usize, g[1] as usize, g[2] as usize]; let f = [g[0] - i[0] as f32, g[1] - i[1] as f32, g[2] - i[2] as f32];
                let c = q.c[ax]; let base = q.v[ax] - (c[0] * f[0] + c[1] * f[1] + c[2] * f[2]) * dx; let o = (i[1] * nx + i[0]) * nz + i[2];
                for y in 0..2 { for x in 0..2 { let w = (if x == 0 { 1.0 - f[0] } else { f[0] }) * (if y == 0 { 1.0 - f[1] } else { f[1] });
                    let u = base + (c[0] * x as f32 + c[1] * y as f32) * dx; let o = o + (y * nx + x) * nz;
                    unsafe { let (m, v) = (mp[ax].sl(o, 2), vp[ax].sl(o, 2)); let (w0, w1) = (w * (1.0 - f[2]), w * f[2]);
                        m[0] += w0; m[1] += w1; v[0] += w0 * u; v[1] += w1 * (u + c[2] * dx); }
                } }
            } }
        }); }
        for a in 0..3 { let m = &self.mass[a]; self.vel[a].par_chunks_mut(nz).zip(self.valid[a].par_chunks_mut(nz)).zip(m.par_chunks(nz)).for_each(|((v, l), m)| for k in 0..nz {
            let ok = m[k] > 1e-6; v[k] = if ok { v[k] / m[k] } else { 0.0 }; l[k] = ok as u8; }); }
    }
    fn forces(&mut self, dt: f32) {
        let [nx, _, nz] = self.n; let dx = self.dx; let t = self.t;
        let rate = (dt * 60.0).min(1.0);
        // Mean level of the open inner water; the wave maker adds a slow current to hold it at SEA.
        let mut lv = (0.0, 0.0); for (x, y) in (0..60).map(|i| (1.0 + (i % 10) as f32 * 0.08, 0.32 + (i / 10) as f32 * 0.09)) { if Waves::band(v3(x, y, 0.0)) > 0.0 || field(v3(x, y, 0.27)) < 0.0 { continue; } let mut z = 0.70; while z > 0.03 && self.fill_at(v3(x, y, z)) < 0.5 { z -= 0.5 * dx; } lv.0 += z; lv.1 += 1.0; }
        let def = SEA - lv.0 / f32::max(lv.1, 1.0); self.lift += (def - self.lift) * (dt / 0.45).min(1.0); let lift = (self.lift * 4.5).clamp(-0.4, 0.45);
        let w = &self.waves; let bias = [-0.42 * lift, 0.907 * lift, 0.0];
        for a in 0..3 { self.vel[a].par_chunks_mut(nz).zip(self.valid[a].par_chunks(nz)).enumerate().for_each(|(c, (v, l))| {
            let (i, j) = (c % nx, c / nx); let mut h = [0.5f32; 3]; h[a] = 0.0;
            if a == 2 { for k in 0..nz { if l[k] > 0 { v[k] -= 9.81 * dt; } } }
            let p = v3(i as f32 + h[0], j as f32 + h[1], h[2]) * dx; let b = Waves::band(p);
            if b > 0.0 { w.column(p.x, p.y, h[2] * dx, dx, nz, a, t, |k, u| if l[k] > 0 || b > 0.9 { v[k] = lerp(v[k], u + bias[a], b * rate); }); }
        }); }
    }
    fn classify(&mut self) {
        let [nx, ny, nz] = self.n; let st = self.st(); let (start, fw) = (&self.start, &self.fw);
        let liq = |c: usize| start[c + 1] > start[c];
        self.flag.par_chunks_mut(nz).enumerate().for_each(|(q, f)| {
            let (i, j) = (q % nx, q / nx); if i == 0 || j == 0 || i == nx - 1 || j == ny - 1 { f.fill(2); return; }
            for k in 0..nz {
                if k == 0 || k == nz - 1 { f[k] = 2; continue; }
                let c = q * nz + k;
                let w: f32 = (0..3).map(|a| fw[a][c] + fw[a][c + st[a]]).sum();
                f[k] = if w == 0.0 { 2 } else if liq(c) { 1 } else {
                    let m = (0..3).map(|a| (liq(c - st[a]) || fw[a][c] == 0.0) as u8 + (liq(c + st[a]) || fw[a][c + st[a]] == 0.0) as u8).sum::<u8>(); (m >= 6) as u8 };
            }
        });
        // Particle distance near the free surface, for the ghost-fluid pressure condition.
        let (flag, p, dx) = (&self.flag, &self.p, self.dx); let pos = |c: usize| { let r = c / nz; v3((r % nx) as f32 + 0.5, (r / nx) as f32 + 0.5, (c % nz) as f32 + 0.5) * dx };
        self.phi.par_chunks_mut(nz).enumerate().for_each(|(q, f)| {
            let (i, j) = (q % nx, q / nx); if i == 0 || j == 0 || i == nx - 1 || j == ny - 1 { return; }
            for k in 1..nz - 1 { let c = q * nz + k; let me = flag[c]; if me == 2 { continue; }
                let near = (0..3).any(|a| flag[c - st[a]] == 1 - me || flag[c + st[a]] == 1 - me);
                f[k] = if me == 1 { -0.5 * dx } else { 0.5 * dx }; if !near { continue; }
                let o = pos(c); let mut m = f32::MAX;
                for dj in 0..3 { for di in 0..3 { let r = c + dj * st[1] + di * st[0] - st[1] - st[0] - 1;
                    for e in &p[start[r] as usize..start[r + 3] as usize] { let d = v3(e.x[0], e.x[1], e.x[2]) - o; m = m.min(d.dot(d)); } } }
                let d = m.sqrt().min(2.0 * dx) - 0.58 * dx; f[k] = if me == 1 { d.min(-0.02 * dx) } else { d.max(0.02 * dx) };
            }
        });
    }
    fn project(&mut self, dt: f32) {
        self.classify();
        let [nx, ny, nz] = self.n; let st = self.st();
        let start = &self.start; let (flag, phi, fw, vel, fill, open) = (&self.flag, &self.phi, &self.fw, &self.vel, &self.fill, &self.open);
        let theta = |l: usize, a: usize| (phi[l] / (phi[l] - phi[a])).clamp(0.12, 1.0);
        let l0 = &mut self.mg.lv[0]; let (d, b) = (Ptr::of(&mut l0.d), Ptr::of(&mut l0.b)); let a3 = [Ptr::of(&mut l0.a[0]), Ptr::of(&mut l0.a[1]), Ptr::of(&mut l0.a[2])];
        (0..nx * ny).into_par_iter().with_min_len(64).for_each(|q| unsafe {
            let edge = q % nx == 0 || q / nx == 0 || q % nx == nx - 1 || q / nx == ny - 1;
            for k in 0..nz { let c = q * nz + k; *d.at(c) = 0.0; *b.at(c) = 0.0; for a in a3 { *a.at(c) = 0.0; }
                if edge || flag[c] != 1 { continue; }
                let (mut di, mut dv, mut inside) = (0f32, 0f32, true);
                for a in 0..3 {
                    let (w0, w1) = (fw[a][c], fw[a][c + st[a]]); dv += w1 * vel[a][c + st[a]] - w0 * vel[a][c];
                    for (w, nb) in [(w0, c - st[a]), (w1, c + st[a])] { match flag[nb] { 1 => di += w, 0 => { di += w / theta(c, nb); inside = false } _ => {} } }
                    if flag[c - st[a]] == 1 { *a3[a].at(c) = w0; }
                }
                let mut r = -dv;
                // Gentle volume control: spread crowded particles, close voids.
                if inside { let e = if open[c] > 0.99 { fill[c] - 1.0 } else { ((start[c + 1] - start[c]) as f32 / (PPC * open[c].max(0.3)) - 1.35).max(0.0) }; r += (0.45 * e).clamp(-0.04, 0.25) * dx_over(self.dx, dt); }
                if di > 1e-4 { *d.at(c) = di; *b.at(c) = r; }
            }
        });
        // Couplings to cells dropped above must vanish too.
        let l0 = &mut self.mg.lv[0]; let dd = &l0.d;
        for a in 0..3 { l0.a[a].par_iter_mut().enumerate().for_each(|(c, v)| if *v != 0.0 && (dd[c] == 0.0 || dd[c - st[a]] == 0.0) { *v = 0.0; }); }
        let (it, rel) = self.mg.solve(2e-4, 40); self.st.iters = it; self.st.rel = rel;
        let sol = &self.mg.sol; let flag = &self.flag;
        for a in 0..3 { let s = st[a]; let w = &fw[a]; self.vel[a].par_chunks_mut(nz).zip(self.valid[a].par_chunks_mut(nz)).enumerate().for_each(|(q, (v, l))| {
            let (i, j) = (q % nx, q / nx); if i == 0 || j == 0 || i == nx - 1 || j == ny - 1 { return; }
            for k in 1..nz - 1 { let c = q * nz + k; let (r, m) = (flag[c], flag[c - s]);
                // Wall next to liquid: true zero normal flow. Deeper in rock: leave to extrapolation.
                if w[c] == 0.0 { v[k] = 0.0; l[k] = if r == 1 || m == 1 { 2 } else { 0 }; continue; }
                if r != 1 && m != 1 { continue; }
                let g = match (r, m) { (1, 1) => sol[c] - sol[c - s], (1, 0) => sol[c] / theta(c, c - s), (0, 1) => -sol[c - s] / theta(c - s, c), _ => { l[k] = 2; continue } };
                v[k] -= g; l[k] = 2;
            }
        }); }
    }
    /// Velocity (and affine matrix) at a point; missing faces take the mean of valid ones. None if nothing is valid.
    #[inline(always)]
    fn gather(&self, x: V3, ax: usize) -> Option<(f32, [f32; 3])> {
        let inv = 1.0 / self.dx; let [nx, ny, nz] = self.n;
        let mut g = [x.x * inv - 0.5, x.y * inv - 0.5, x.z * inv - 0.5]; g[ax] += 0.5;
        let c = |v: f32, n: usize| v.clamp(0.0, n as f32 - 1.01); let g = [c(g[0], nx), c(g[1], ny), c(g[2], nz)];
        let i = [g[0] as usize, g[1] as usize, g[2] as usize]; let f = [g[0] - i[0] as f32, g[1] - i[1] as f32, g[2] - i[2] as f32];
        let o = (i[1] * nx + i[0]) * nz + i[2]; let (v, l) = (&self.vel[ax], &self.valid[ax]);
        let os = [o, o + nz, o + nx * nz, o + nx * nz + nz];
        let mut u = [0f32; 8]; let mut m = [0u8; 8];
        for q in 0..4 { u[q * 2] = v[os[q]]; u[q * 2 + 1] = v[os[q] + 1]; m[q * 2] = l[os[q]]; m[q * 2 + 1] = l[os[q] + 1]; }
        if m != [2; 8] {
            let best = m.iter().fold(0, |a, &b| a.max(b)); if best == 0 { return None; }
            let (mut s, mut n) = (0.0, 0.0); for q in 0..8 { if m[q] == best { s += u[q]; n += 1.0; } }
            s /= n; for q in 0..8 { if m[q] != best { u[q] = s; } }
        }
        let z = |q: usize| lerp(u[q], u[q + 1], f[2]); let (a, b, c, d) = (z(0), z(2), z(4), z(6));
        let (ab, cd) = (lerp(a, b, f[0]), lerp(c, d, f[0]));
        let dz = |q: usize| u[q + 1] - u[q]; let gz = lerp(lerp(dz(0), dz(2), f[0]), lerp(dz(4), dz(6), f[0]), f[1]);
        Some((lerp(ab, cd, f[1]), [lerp(b - a, d - c, f[1]) * inv, (cd - ab) * inv, gz * inv]))
    }
    fn velocity(&self, x: V3) -> Option<V3> { Some(v3(self.gather(x, 0)?.0, self.gather(x, 1)?.0, self.gather(x, 2)?.0)) }

    fn g2p(&mut self, dt: f32) {
        let mut p = std::mem::take(&mut self.p); let s = &*self; let dx = s.dx; let t = s.t + dt; let nx = s.n[0];
        let eta: Vec<f32> = (0..nx * s.n[1]).into_par_iter().map(|c| { let q = v3((c % nx) as f32 + 0.5, (c / nx) as f32 + 0.5, 0.0) * dx; if Waves::band(q) > 0.3 { s.waves.eval(v3(q.x, q.y, SEA), t).0 } else { 0.0 } }).collect(); let eta = &eta;
        let hi = splat(0.0) + v3(DOMAIN[0], DOMAIN[1], DOMAIN[2]) - splat(1.05 * dx);
        let vm = p.par_chunks_mut(8192).map(|c| { let mut vm = 0f32; for q in c {
            let x = v3(q.x[0], q.x[1], q.x[2]);
            for a in 0..3 { if let Some((v, c)) = s.gather(x, a) { q.v[a] = v; q.c[a] = c; } else { q.c[a] = [0.0; 3]; if a == 2 { q.v[2] -= 9.81 * dt; } } }
            let mut v = v3(q.v[0], q.v[1], q.v[2]); let l = v.len();
            if l > 6.0 { v = v * (6.0 / l); q.v = v.arr(); }
            vm = vm.max(l);
            let m = s.velocity(x + v * (0.5 * dt)).unwrap_or(v); let m = if (m - v).len() > 1.0 + 0.5 * l { v } else { m };
            let mut n = x + m * dt;
            // Push out of rock and drop the inward velocity.
            let d = s.tri(&s.solid, n) - 0.12 * dx;
            if d < 0.0 { let g = s.trig(&s.solid, n).norm(); n += g * (-d).min(1.5 * dx); let vn = v.dot(g); if vn < 0.0 { v = v - g * vn; q.v = v.arr(); } }
            // Relieve overcrowded cut cells by moving particles away from the rock.
            else if d < 2.0 * dx { let c = s.ix((x.x / dx) as usize, (x.y / dx) as usize, (x.z / dx) as usize); let cap = PPC * (0.15 + s.open[c]); let m = s.count(c) as f32;
                if m > cap * 1.15 && hash1(q.id ^ (s.step as u32).wrapping_mul(7919)) < 0.8 * (m - cap) / m { n += s.trig(&s.solid, n).norm() * (dx * (0.4 + 0.6 * hash1(q.id))); } }
            let deep = d < -1.6 * dx;
            n = v3(n.x.clamp(1.05 * dx, hi.x), n.y.clamp(1.05 * dx, hi.y), n.z.max(1.05 * dx));
            q.x = n.arr();
            let b = Waves::band(n); if b > 0.55 && n.z > SEA - 0.2 && n.z > eta[(n.y / dx) as usize * nx + (n.x / dx) as usize] + 0.4 * dx { q.x[0] = DEAD * 2.0; }
            if deep { q.x[0] = DEAD * 2.0; }
            // Thin overcrowded cells in the band so the wave maker keeps constant density.
            if b > 0.3 { let c = s.ix((x.x / dx) as usize, (x.y / dx) as usize, (x.z / dx) as usize); let m = s.count(c); if m > 10 && hash1(q.id ^ s.step as u32) < 0.5 * (m - 10) as f32 / m as f32 { q.x[0] = DEAD * 2.0; } }
        } vm }).reduce(|| 0.0, f32::max);
        self.st.vmax = vm;
        // Refill the wave-maker band.
        let s = &*self; let [nx, ny, nz] = s.n; let step = s.step;
        let new: Vec<P> = (1..ny - 1).into_par_iter().flat_map_iter(|j| { let mut out = vec![]; let mut r = Rng::new(step * 4096 + j as u64);
            for i in 1..nx - 1 { let q = v3(i as f32 + 0.5, j as f32 + 0.5, 0.0) * dx; if Waves::band(q) < 0.55 { continue; }
                let e = eta[j * nx + i];
                for k in 1..nz - 1 { let c = s.ix(i, j, k); if (k + 1) as f32 * dx > e { break; } let m = s.count(c);
                    if m < 5 && s.open[c] > 0.5 { s.seed(c, 8 - m as usize, &mut r, |p| (true, s.waves.eval(p, t).1), &mut out); } } }
            out }).collect();
        p.extend_from_slice(&new); self.p = p;
    }

    fn whitewater(&mut self, dt: f32) {
        let s = &*self; let [nx, ny, nz] = s.n; let dx = s.dx; let step = s.step; let cellv = (dx / 0.006).powi(2);
        // Emission from velocity differences inside near-surface cells (trapped air).
        let new: Vec<Dif> = (2..ny - 2).into_par_iter().flat_map_iter(|j| { let mut out = vec![]; let mut r = Rng::new((step << 20) + j as u64 + 5);
            for i in 2..nx - 2 { for k in 2..nz - 2 { let c = s.ix(i, j, k); let f = s.fill[c]; if !(0.06..0.93).contains(&f) { continue; }
                let l = &s.p[s.start[c] as usize..s.start[c + 1] as usize]; if l.len() < 2 { continue; }
                let mut m = splat(0.0); let mut e = 0.0; for q in l { let v = v3(q.v[0], q.v[1], q.v[2]); m += v; e += v.dot(v); }
                let n = 1.0 / l.len() as f32; m = m * n; let sd = (e * n - m.dot(m)).max(0.0).sqrt() * (0.006 / dx).sqrt();
                let sp = m.len(); let po = v3(i as f32, j as f32, k as f32) * dx;
                let edge = 1.0 - Waves::band(po);
                let rate = 11000.0 * smooth(0.13, 0.55, sd) * smooth(0.25, 1.4, sp) * edge * cellv;
                let mut cnt = (rate * dt + r.f()) as i32;
                while cnt > 0 { cnt -= 1; let q = l[(r.f() * l.len() as f32) as usize % l.len()];
                    let x = v3(q.x[0], q.x[1], q.x[2]) + v3(r.s(), r.s(), r.s()) * (0.35 * dx); let v = v3(q.v[0], q.v[1], q.v[2]);
                    let spray = f < 0.36 && sp > 0.9 && r.f() < 0.06;
                    let life = if r.f() < 0.45 { 0.25 + 0.7 * r.f() } else { 1.0 + 3.4 * r.f() };
                    if spray { let g = r.f(); out.push(Dif { x, v: v * (1.0 + 0.25 * r.f()) + v3(r.s(), r.s(), r.s()) * (0.22 * sp), life: 3.0, r: 0.35 + 1.1 * g * g * g, kind: Kind::Spray, id: r.u() }); }
                    else { out.push(Dif { x, v, life, r: 0.40 + 0.5 * r.f(), kind: Kind::Foam, id: r.u() }); }
                }
            } } 
            // Foam drifting in from the open sea.
            for i in 2..nx - 2 { let q = v3(i as f32 + 0.5, j as f32 + 0.5, 0.0) * dx; let b = Waves::band(q); if b < 0.05 || b > 0.7 { continue; }
                let mut c = (15.0 * cellv * dt * 60.0 * 0.25 + r.f()) as i32; while c > 0 { c -= 1; let mut x = q + v3(r.s(), r.s(), 0.0) * (0.5 * dx); 
                    if !lace(x - v3(-0.42, 0.907, 0.0) * (0.45 * s.t), s.t, r.f()) { continue; } let (e, v) = s.waves.eval(v3(x.x, x.y, SEA), s.t); x.z = e;
                    if s.tri(&s.solid, x) < 0.0 { continue; }
                    out.push(Dif { x, v, life: 0.4 + 2.6 * r.f(), r: 0.42 + 0.45 * r.f(), kind: Kind::Foam, id: r.u() }); } }
            out }).collect();
        let mut dif = std::mem::take(&mut self.dif); dif.extend_from_slice(&new);
        let s = &*self; let hi = v3(DOMAIN[0], DOMAIN[1], DOMAIN[2]) - splat(1.5 * dx); let wp = Ptr(self.wet.as_ptr() as *mut f32); let wn = s.wn;
        // Foam rafts: areal density (1 = a closed layer) whose gradient pushes crowded foam apart.
        const FC: f32 = 0.006; let fnx = (DOMAIN[0] / FC) as usize + 2; let fny = (DOMAIN[1] / FC) as usize + 2; let mut den = vec![0f32; fnx * fny];
        for q in &dif { if q.kind == Kind::Foam { den[(q.x.y / FC) as usize * fnx + (q.x.x / FC) as usize] += 1.0 / 26.0; } }
        for s in [1, fnx, 1, fnx] { let a = den.clone(); let l = a.len(); den.par_iter_mut().enumerate().for_each(|(c, v)| if c >= s && c + s < l { *v = 0.25 * a[c - s] + 0.5 * a[c] + 0.25 * a[c + s]; }); }
        let raft = |x: V3| { let g = |ox: f32, oy: f32| { let (u, v) = ((x.x + ox) / FC - 0.5, (x.y + oy) / FC - 0.5); let (i, j) = ((u.max(0.0) as usize).min(fnx - 2), (v.max(0.0) as usize).min(fny - 2)); let (a, b) = (u - i as f32, v - j as f32); let o = j * fnx + i;
                let d = lerp(lerp(den[o], den[o + 1], a), lerp(den[o + fnx], den[o + fnx + 1], a), b); (d - 0.35).max(0.0).min(8.0) };
            let h = 0.004; let f = v3(g(h, 0.0) - g(-h, 0.0), g(0.0, h) - g(0.0, -h), 0.0) * (-7.5e-4 / (2.0 * h)); let l = f.len(); f * (0.32 / l.max(0.32)) };
        let imp: f32 = dif.par_chunks_mut(4096).map(|c| { let mut imp = 0f32; for q in c {
            let f = s.fill_at(q.x); let was = q.kind;
            q.kind = if f < 0.10 { Kind::Spray } else if f < 0.80 { Kind::Foam } else { Kind::Bubble };
            match q.kind {
                Kind::Spray => { q.v = q.v * (1.0 - (0.9 / q.r).min(5.0) * dt * 0.6); q.v.z -= 9.81 * dt; q.x += q.v * dt; q.life -= dt * 0.3;
                    if was != Kind::Spray { q.life = q.life.min(1.0); } }
                Kind::Foam => { let v = s.velocity(q.x).unwrap_or(q.v);
                    if was == Kind::Spray { imp += (q.v - v).len(); q.life = q.life.min(0.35); }
                    // Stay on the surface: relax along the fill gradient towards 0.45.
                    let g = s.trig(&s.fill, q.x - splat(0.5 * dx)); let gl = g.len(); let corr = if gl > 12.0 { g * (((0.45 - f) / (gl * gl)).clamp(-0.6 * dx / gl, 0.6 * dx / gl)) } else { splat(0.0) };
                    let m = s.velocity(q.x + v * (0.5 * dt)).unwrap_or(v); q.v = v;
                    // Unresolved surface turbulence: coherent swirls open the foam into lace, a small random walk softens filaments.
                    let u = 0.040 + 0.065 * v.len().min(2.0); let mut r = Rng::new(((q.id as u64) << 24) ^ step); let w = (2.0 * 0.6e-4 * dt).sqrt();
                    let m = m + (swirl(q.x, 24.0, s.t * 1.6) + swirl(q.x + splat(3.0), 62.0, s.t * 3.0) * 0.75) * u + v3(r.s(), r.s(), 0.0) * (1.7 * w / dt) + raft(q.x);
                    q.x += m * dt + corr * (12.0 * dt).min(1.0); q.life -= dt; }
                Kind::Bubble => { let v = s.velocity(q.x).unwrap_or(q.v); q.v = v + v3(0.0, 0.0, 0.22 + 0.22 * hash1(q.id)); q.x += q.v * dt; q.life -= dt * 0.35; }
            }
            let d = s.tri(&s.solid, q.x);
            if d < 0.0 { if q.kind == Kind::Spray { imp += 0.5 * q.v.len(); q.life = -1.0;
                    let w = q.x * (0.5 / dx); let (a, b, c) = (w.x as usize, w.y as usize, w.z as usize); if a < wn[0] && b < wn[1] && c < wn[2] { unsafe { let e = wp.at((b * wn[0] + a) * wn[2] + c); *e = (*e + 0.15).min(1.0); } } }
                else { q.x += s.trig(&s.solid, q.x).norm() * (-d).min(dx); } }
            if q.x.x < 1.5 * dx || q.x.y < 1.5 * dx || q.x.z < 1.5 * dx || q.x.x > hi.x || q.x.y > hi.y || q.x.z > hi.z { q.life = -1.0; }
        } imp }).sum();
        self.st.impact += imp;
        dif.retain(|q| q.life > 0.0); self.dif = dif;
        let (n, start) = (self.n, &self.start); let k0 = (-dt / 9.0).exp();
        self.wet.par_iter_mut().enumerate().for_each(|(c, w)| { let (k, q) = (c % wn[2], c / wn[2]); let (i, j) = (q % wn[0], q / wn[0]); *w *= k0; let mut m = 0;
            for a in 0..2 { for b in 0..2 { let (i, j, k) = (i * 2 + a, j * 2 + b, k * 2); if i < n[0] && j < n[1] && k + 1 < n[2] { let o = (j * n[0] + i) * n[2] + k; m += start[o + 2] - start[o]; } } }
            if m > 1 { *w = 1.0; } });
    }
    pub fn substep(&mut self, dt: f32) {
        let mut c = std::time::Instant::now(); let mut lap = |s: &mut Sim, i: usize| { s.prof[i] += c.elapsed().as_secs_f32(); c = std::time::Instant::now(); };
        self.sort(); lap(self, 0); self.build_fill(); lap(self, 1); self.p2g(); lap(self, 2); self.forces(dt); lap(self, 3);
        self.project(dt); lap(self, 4); self.whitewater(dt); lap(self, 5); self.g2p(dt); lap(self, 6);
        self.t += dt; self.step += 1; self.st.steps += 1;
    }
    pub fn advance(&mut self, frame: f32) {
        self.st.impact = 0.0; self.st.steps = 0;
        let mut left = frame; while left > 1e-6 {
            let dt = (2.4 * self.dx / self.st.vmax.max(0.8)).clamp(frame / 10.0, frame / 3.0);
            let n = (left / dt).ceil().max(1.0); let dt = left / n; self.substep(dt); left -= dt;
        }
        self.sort(); self.build_fill();
    }
}
#[inline(always)] fn dx_over(dx: f32, dt: f32) -> f32 { dx / dt }

/// Divergence-free horizontal velocity from a drifting stream function.
fn swirl(x: V3, k: f32, t: f32) -> V3 {
    let p = v3(x.x * k, x.y * k, t); let e = 0.08; let n = noise(p); v3((noise(p + v3(0.0, e, 0.0)) - n) / e, -(noise(p + v3(e, 0.0, 0.0)) - n) / e, 0.0)
}

/// Stochastic lacy foam mask on the sea surface.
fn lace(x: V3, t: f32, r: f32) -> bool {
    let p = v3(x.x, x.y, t * 0.05) * 5.0; let q = p + v3(noise(p * 1.3 + splat(5.0)), noise(p * 1.3 + splat(9.0)), 0.0) * 0.7;
    let a = 1.0 - (noise(q * 1.7) * 2.2).abs(); let b = 1.0 - (noise(q * 4.3 + splat(3.0)) * 2.2).abs();
    let patch = smooth(-0.05, 0.35, fbm(p * 0.6 + splat(20.0), 3));
    r < smooth(0.55, 1.0, a * 0.65 + b * 0.45) * patch
}
impl Sim {
    /// Particle counts and mean occupancy by region: rock cells, wave band, interior bulk, interior surface.
    pub fn diag(&self) -> String {
        let mut a = [(0u64, 0u64); 4];
        for c in 0..self.flag.len() { let n = self.count(c) as u64; if n == 0 { continue; }
            let q = if self.open[c] < 0.5 { 0 } else if Waves::band(self.pos(c)) > 0.0 { 1 } else if self.fill[c] > 0.9 { 2 } else { 3 }; a[q].0 += n; a[q].1 += 1; }
        let mut dist = [(0u64, 0u64, 0f64); 7];
        for c in 0..self.flag.len() { if self.flag[c] != 1 || Waves::band(self.pos(c)) > 0.0 || self.fill[c] < 0.9 { continue; } let d = self.solid[c] / self.dx; let q = if self.open[c] < 0.99 { 0 } else { (1.0 + d.max(0.0) * 0.7).min(6.0) as usize }; dist[q].0 += self.count(c) as u64; dist[q].1 += 1; dist[q].2 += self.open[c] as f64; }
        let mut lv = format!("occupancy by rock distance {:.1?}\n   ", dist.map(|(n, c, o)| (n as f64 / o.max(1.0), c))); for (x, y) in [(1.2, 0.03), (1.6, 0.03), (1.2, 0.15), (2.04, 0.5), (2.04, 0.9), (1.9, 0.6), (1.2, 0.35), (1.5, 0.7)] { let mut z = 0.7; while z > 0.02 && self.fill_at(v3(x, y, z)) < 0.5 { z -= 0.003; } lv += &format!(" ({x},{y}) {:.3}/{:.3}", z, self.waves.eval(v3(x, y, SEA), self.t).0); }
        format!("level/target{lv}\n   rock/band/bulk/surf {:?} prof[sort fill p2g forces proj ww g2p] {:.2?}", a.map(|(n, c)| (n / 1000, (n as f32 / c.max(1) as f32 * 10.0).round() / 10.0)), self.prof)
    }
}
