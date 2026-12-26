//! Sparse 8^3 brick storage of an implicit field plus empty-space-skipping ray marching.
use crate::math::*;
use rayon::prelude::*;

pub struct Skip { pub org: V3, pub size: f32, pub n: [usize; 3], pub dist: Vec<u8> }
impl Skip {
    /// `occupied` -> Chebyshev distance in bricks (0 = occupied).
    pub fn new(org: V3, size: f32, n: [usize; 3], occupied: impl Fn(usize) -> bool) -> Skip {
        let mut dist: Vec<u8> = (0..n[0] * n[1] * n[2]).map(|i| if occupied(i) { 0 } else { 250 }).collect();
        let st = [n[2], n[0] * n[2], 1];
        // Separable propagation is exact for the Chebyshev metric when done as repeated max/min sweeps.
        for _ in 0..2 {
            for rev in [false, true] {
                let tot = dist.len();
                for c in 0..tot {
                    let i = if rev { tot - 1 - c } else { c };
                    if dist[i] == 0 { continue; }
                    let (z, r) = (i % n[2], i / n[2]); let (x, y) = (r % n[0], r / n[0]);
                    let mut m = dist[i];
                    for dy in -1i32..=1 { for dx in -1i32..=1 { for dz in -1i32..=1 {
                        let (a, b, c) = (x as i32 + dx, y as i32 + dy, z as i32 + dz);
                        if a < 0 || b < 0 || c < 0 || a >= n[0] as i32 || b >= n[1] as i32 || c >= n[2] as i32 { continue; }
                        m = m.min(dist[b as usize * st[1] + a as usize * st[0] + c as usize].saturating_add(1));
                    } } }
                    dist[i] = m;
                }
            }
        }
        Skip { org, size, n, dist }
    }
    #[inline(always)]
    pub fn cell(&self, p: V3) -> Option<(usize, [i32; 3])> {
        let q = (p - self.org) * (1.0 / self.size);
        let (i, j, k) = (fl(q.x), fl(q.y), fl(q.z));
        if i < 0 || j < 0 || k < 0 || i >= self.n[0] as i32 || j >= self.n[1] as i32 || k >= self.n[2] as i32 { return None; }
        Some(((j as usize * self.n[0] + i as usize) * self.n[2] + k as usize, [i, j, k]))
    }
    /// Entry/exit of the whole grid box.
    pub fn clip(&self, o: V3, inv: V3) -> (f32, f32) {
        let hi = self.org + v3(self.n[0] as f32, self.n[1] as f32, self.n[2] as f32) * self.size;
        let a = (self.org - o) * inv; let b = (hi - o) * inv;
        (a.x.min(b.x).max(a.y.min(b.y)).max(a.z.min(b.z)), a.x.max(b.x).min(a.y.max(b.y)).min(a.z.max(b.z)))
    }
    /// March until `f` changes from `sign*f>0` to `sign*f<=0`. Returns hit distance.
    #[inline]
    pub fn march(&self, o: V3, d: V3, t0: f32, t1: f32, vox: f32, lip: f32, sign: f32, f: impl Fn(V3) -> f32) -> Option<f32> {
        let e = |a: f32| if a.abs() < 1e-7 { 1e-7f32.copysign(a) } else { a };
        let inv = v3(1.0 / e(d.x), 1.0 / e(d.y), 1.0 / e(d.z));
        let (a, b) = self.clip(o, inv);
        let mut t = t0.max(a + 1e-5); let t1 = t1.min(b - 1e-5);
        let mut last: Option<(f32, f32)> = None;
        while t < t1 {
            let p = o + d * t;
            let (c, ijk) = self.cell(p)?;
            let ds = self.dist[c];
            if ds > 0 && !(last.is_some() && f(p) * sign <= 0.0) {
                let r = ds as i32 - 1;
                let lo = self.org + v3((ijk[0] - r) as f32, (ijk[1] - r) as f32, (ijk[2] - r) as f32) * self.size;
                let w = (2 * r + 1) as f32 * self.size;
                let (a, b) = ((lo - o) * inv, (lo + splat(w) - o) * inv);
                t = a.x.max(b.x).min(a.y.max(b.y)).min(a.z.max(b.z)).max(t) + 1e-5 + t * 2e-7;
                last = None;
                continue;
            }
            let v = f(p) * sign;
            if v <= 0.0 {
                let (mut ta, mut va) = match last { Some(l) => l, None => return Some(t) };
                let (mut tb, mut vb) = (t, v);
                for i in 0..7 {
                    // Regula falsi, with bisection first when the bracket is wide.
                    let u = if i < 2 && tb - ta > vox { 0.5 } else { (va / (va - vb)).clamp(0.05, 0.95) };
                    let tm = ta + (tb - ta) * u;
                    let vm = f(o + d * tm) * sign;
                    if vm > 0.0 { ta = tm; va = vm; } else { tb = tm; vb = vm; }
                    if tb - ta < vox * 0.02 { break; }
                }
                return Some(ta + (tb - ta) * va / (va - vb));
            }
            last = Some((t, v));
            t += (v * lip).clamp(vox * 0.35, vox * 3.0);
        }
        None
    }
}

const S: usize = 9;
pub struct RockGrid { pub vox: f32, pub skip: Skip, idx: Vec<u32>, data: Vec<i16>, scale: f32 }
impl RockGrid {
    pub fn bake(org: V3, hi: V3, vox: f32, want: impl Fn(V3) -> bool + Sync, f: impl Fn(V3) -> f32 + Sync) -> RockGrid {
        let size = vox * 8.0; let e = (hi - org) / size;
        let n = [e.x.ceil() as usize, e.y.ceil() as usize, e.z.ceil() as usize];
        let tot = n[0] * n[1] * n[2];
        let pos = |i: usize| { let (k, r) = (i % n[2], i / n[2]); org + v3((r % n[0]) as f32, (r / n[0]) as f32, k as f32) * size };
        let act: Vec<u32> = (0..tot).into_par_iter().filter(|&i| {
            let c = pos(i) + splat(size * 0.5); want(c) && f(c).abs() < 0.07 && (0..8).any(|q| { let g = |b: usize| if q >> b & 1 == 1 { size * 0.25 } else { -size * 0.25 }; f(c + v3(g(0), g(1), g(2))).abs() < size + 0.011 })
        }).map(|i| i as u32).collect();
        let scale = 0.03 / 32767.0;
        let mut data = vec![0i16; act.len() * S * S * S];
        let keep: Vec<bool> = data.par_chunks_mut(S * S * S).zip(&act).map(|(d, &b)| {
            let o = pos(b as usize); let (mut p, mut m) = (false, false);
            for y in 0..S { for x in 0..S { for z in 0..S {
                let v = f(o + v3(x as f32, y as f32, z as f32) * vox);
                if v > 0.0 { p = true } else { m = true }
                d[(y * S + x) * S + z] = (v / scale).clamp(-32767.0, 32767.0) as i16;
            } } }
            p && m
        }).collect();
        let mut idx = vec![0u32; tot];
        // Keep only bricks crossed by the surface; the rest is skipped space.
        let mut out = 0;
        for (a, &b) in act.iter().enumerate() {
            if !keep[a] { continue; }
            if a != out { data.copy_within(a * 729..(a + 1) * 729, out * 729); }
            idx[b as usize] = out as u32 + 1; out += 1;
        }
        data.truncate(out * 729); data.shrink_to_fit();
        let skip = Skip::new(org, size, n, |i| idx[i] > 0);
        // Mark solid interior so a ray that jumps a thin ledge is caught.
        idx.par_iter_mut().enumerate().for_each(|(i, v)| if *v == 0 && f(pos(i) + splat(size * 0.5)) < 0.0 { *v = u32::MAX; });
        eprintln!("rock: {} bricks at {:.2} mm ({} MB)", out, vox * 1e3, data.len() * 2 >> 20);
        RockGrid { vox, skip, idx, data, scale }
    }
    #[inline]
    pub fn sample(&self, p: V3) -> f32 {
        let Some((c, ijk)) = self.skip.cell(p) else { return 0.02 };
        let b = self.idx[c]; if b == 0 { return 0.01; } if b == u32::MAX { return -0.01; }
        let q = (p - self.skip.org) * (1.0 / self.vox) - v3(ijk[0] as f32, ijk[1] as f32, ijk[2] as f32) * 8.0;
        let (i, j, k) = ((q.x as usize).min(7), (q.y as usize).min(7), (q.z as usize).min(7));
        let (x, y, z) = (q.x - i as f32, q.y - j as f32, q.z - k as f32);
        let o = (b as usize - 1) * 729 + (j * S + i) * S + k; let d = &self.data[o..o + 92];
        let g = |a: usize| lerp(d[a] as f32, d[a + 1] as f32, z);
        lerp(lerp(g(0), g(9), x), lerp(g(81), g(90), x), y) * self.scale
    }
    pub fn normal(&self, p: V3, h: f32) -> V3 {
        // Tetrahedral differences.
        let (a, b, c, d) = (v3(1., -1., -1.), v3(-1., -1., 1.), v3(-1., 1., -1.), v3(1., 1., 1.));
        (a * self.sample(p + a * h) + b * self.sample(p + b * h) + c * self.sample(p + c * h) + d * self.sample(p + d * h)).norm()
    }
    pub fn trace(&self, o: V3, d: V3, t0: f32, t1: f32) -> Option<f32> {
        self.skip.march(o, d, t0, t1, self.vox, 0.55, 1.0, |p| self.sample(p))
    }
}
