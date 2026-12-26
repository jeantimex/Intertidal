//! Conjugate gradients preconditioned by an unsmoothed-aggregation multigrid V-cycle.
//! Matrix: 7-point, `d` diagonal, `a[axis][c]` = coupling between c-axis neighbour c-1 and c (stored positive).
use crate::math::*;
use rayon::prelude::*;

pub struct Level { pub n: [usize; 3], pub inv: Vec<f32>, pub d: Vec<f32>, pub a: [Vec<f32>; 3], pub x: Vec<f32>, pub b: Vec<f32>, pub r: Vec<f32>, pub span: Vec<(u16, u16)> }
impl Level {
    fn new(n: [usize; 3]) -> Level {
        let t = n[0] * n[1] * n[2]; let z = || vec![0.0f32; t];
        Level { n, inv: z(), d: z(), a: [z(), z(), z()], x: z(), b: z(), r: z(), span: vec![(0, 0); n[0] * n[1]] }
    }
    fn strides(&self) -> [usize; 3] { [self.n[2], self.n[0] * self.n[2], 1] }
    /// Compute inverse diagonal and active z-span per column.
    pub fn finish(&mut self) {
        let nz = self.n[2];
        let d = &self.d;
        self.inv.par_chunks_mut(nz).zip(self.span.par_iter_mut()).enumerate().for_each(|(c, (inv, sp))| {
            let d = &d[c * nz..(c + 1) * nz]; let (mut lo, mut hi) = (nz, 0);
            for k in 0..nz { if d[k] > 1e-5 { inv[k] = 1.0 / d[k]; lo = lo.min(k); hi = k + 1; } else { inv[k] = 0.0; } }
            *sp = if hi > 0 { (lo as u16, hi as u16) } else { (0, 0) };
        });
    }
}
/// For every active interior column: f(column start index, lo, hi, column id).
#[inline]
fn columns(l: &Level, f: impl Fn(usize, usize, usize, usize) + Sync) {
    let [nx, ny, nz] = l.n; let sp = &l.span;
    (1..ny - 1).into_par_iter().with_min_len((60000 / (nx * nz)).max(2)).for_each(|j| for i in 1..nx - 1 {
        let c = j * nx + i; let (lo, hi) = sp[c];
        if hi > lo { f(c * nz, (lo as usize).max(1), (hi as usize).min(nz - 1), c); }
    });
}
/// Sum of neighbour couplings times x, for one column.
#[inline(always)]
fn offdiag(l: &Level, x: &[f32], o: usize, lo: usize, hi: usize, out: &mut [f32]) {
    let [sx, sy, _] = l.strides(); let m = hi - lo; let s = o + lo;
    let (xm, xp, ym, yp) = (&x[s - sx..s - sx + m], &x[s + sx..s + sx + m], &x[s - sy..s - sy + m], &x[s + sy..s + sy + m]);
    let (zm, zp) = (&x[s - 1..s - 1 + m], &x[s + 1..s + 1 + m]);
    let (a0, a1) = (&l.a[0][s..s + m], &l.a[0][s + sx..s + sx + m]);
    let (b0, b1) = (&l.a[1][s..s + m], &l.a[1][s + sy..s + sy + m]);
    let (c0, c1) = (&l.a[2][s..s + m], &l.a[2][s + 1..s + 1 + m]);
    let out = &mut out[..m];
    for k in 0..m { out[k] = a0[k] * xm[k] + a1[k] * xp[k] + b0[k] * ym[k] + b1[k] * yp[k] + c0[k] * zm[k] + c1[k] * zp[k]; }
}
fn view(p: Ptr<f32>, n: usize) -> &'static [f32] { unsafe { std::slice::from_raw_parts(p.0, n) } }

fn smooth_rb(l: &mut Level, colors: [usize; 2]) {
    let xp = Ptr(l.x.as_mut_ptr()); let len = l.x.len(); let l = &*l; let nx = l.n[0];
    for color in colors {
        columns(l, |o, lo, hi, c| {
            let mut t = [0f32; 512]; let x = view(xp, len);
            offdiag(l, x, o, lo, hi, &mut t);
            let par = (c % nx + c / nx + lo + color) & 1; let m = hi - lo;
            let xs = unsafe { xp.sl(o + lo, m) }; let (b, inv) = (&l.b[o + lo..o + hi], &l.inv[o + lo..o + hi]);
            for k in 0..m { let v = (b[k] + t[k]) * inv[k]; xs[k] = if (k + par) & 1 == 0 { v } else { xs[k] }; }
        });
    }
}
pub struct Mg { pub lv: Vec<Level>, p: Vec<f32>, q: Vec<f32>, pub sol: Vec<f32>, res: Vec<f32> }
impl Mg {
    pub fn new(n: [usize; 3]) -> Mg {
        let mut lv = vec![Level::new(n)]; let mut m = n;
        while m.iter().min().unwrap() > &10 { m = [m[0] / 2 + 2, m[1] / 2 + 2, m[2] / 2 + 2]; lv.push(Level::new(m)); }
        let t = n[0] * n[1] * n[2];
        Mg { lv, p: vec![0.0; t], q: vec![0.0; t], sol: vec![0.0; t], res: vec![0.0; t] }
    }
    // Fine cell i maps to coarse (i+1)/2 : keeps a ghost layer at both ends.
    fn coarsen(&mut self) {
        for q in 1..self.lv.len() {
            let (a, b) = self.lv.split_at_mut(q); let f = &a[q - 1]; let c = &mut b[0];
            let [nx, ny, nz] = f.n; let [cx, cy, cz] = c.n; let st = f.strides();
            let (cd, ca) = (Ptr::of(&mut c.d), [Ptr::of(&mut c.a[0]), Ptr::of(&mut c.a[1]), Ptr::of(&mut c.a[2])]);
            (0..cy).into_par_iter().for_each(|cj| unsafe {
                for i in 0..cx * cz { *cd.at(cj * cx * cz + i) = 0.0; for a in ca { *a.at(cj * cx * cz + i) = 0.0; } }
                for j in (cj * 2).saturating_sub(1)..(cj * 2 + 1).min(ny) { for i in 0..nx {
                    let (lo, hi) = f.span[j * nx + i]; let ci = (i + 1) / 2;
                    for k in lo as usize..hi as usize {
                        let s = (j * nx + i) * nz + k; let t = (cj * cx + ci) * cz + (k + 1) / 2;
                        let mut d = f.d[s];
                        for (ax, odd) in [i & 1, j & 1, k & 1].into_iter().enumerate() {
                            let v = f.a[ax][s];
                            if odd == 1 { *ca[ax].at(t) += 0.5 * v; } else { d -= 2.0 * v; }
                        }
                        *cd.at(t) += 0.5 * d;
                    }
                } }
            });
            let _ = st; c.finish();
        }
    }
    fn vcycle(&mut self, q: usize) {
        let last = self.lv.len() - 1;
        { let l = &mut self.lv[q]; let xp = Ptr::of(&mut l.x); columns(l, |o, lo, hi, _| unsafe { xp.sl(o + lo, hi - lo).fill(0.0) }); }
        if q == last { for _ in 0..12 { smooth_rb(&mut self.lv[q], [0, 1]); smooth_rb(&mut self.lv[q], [1, 0]); } return; }
        smooth_rb(&mut self.lv[q], [0, 1]);
        {
            let (a, b) = self.lv.split_at_mut(q + 1); let f = &mut a[q]; let c = &mut b[0];
            let rp = Ptr::of(&mut f.r); let f = &*f;
            columns(f, |o, lo, hi, _| {
                let mut t = [0f32; 512]; offdiag(f, &f.x, o, lo, hi, &mut t);
                let r = unsafe { rp.sl(o + lo, hi - lo) }; let (x, b, d, inv) = (&f.x[o + lo..o + hi], &f.b[o + lo..o + hi], &f.d[o + lo..o + hi], &f.inv[o + lo..o + hi]);
                for k in 0..hi - lo { r[k] = if inv[k] > 0.0 { b[k] + t[k] - d[k] * x[k] } else { 0.0 }; }
            });
            let [nx, ny, nz] = f.n; let [cx, _, cz] = c.n;
            c.b.par_chunks_mut(cx * cz).enumerate().for_each(|(cj, cb)| {
                cb.fill(0.0);
                for j in (cj * 2).saturating_sub(1).max(1)..(cj * 2 + 1).min(ny - 1) { for i in 1..nx - 1 {
                    let (lo, hi) = f.span[j * nx + i]; let o = (j * nx + i) * nz; let t = (i + 1) / 2 * cz;
                    for k in (lo as usize).max(1)..(hi as usize).min(nz - 1) { cb[t + (k + 1) / 2] += f.r[o + k]; }
                } }
            });
        }
        self.vcycle(q + 1);
        {
            let (a, b) = self.lv.split_at_mut(q + 1); let f = &mut a[q]; let c = &b[0];
            let xp = Ptr::of(&mut f.x); let f = &*f; let nx = f.n[0]; let [cx, _, cz] = c.n;
            columns(f, |o, lo, hi, col| {
                let t = (((col / nx) + 1) / 2 * cx + (col % nx + 1) / 2) * cz;
                for k in lo..hi { if f.inv[o + k] > 0.0 { unsafe { *xp.at(o + k) += c.x[t + (k + 1) / 2]; } } }
            });
        }
        smooth_rb(&mut self.lv[q], [1, 0]);
    }
    fn dot(l: &Level, a: &[f32], b: &[f32]) -> f64 {
        let [nx, ny, nz] = l.n;
        (1..ny - 1).into_par_iter().map(|j| { let mut s = 0f64; for i in 1..nx - 1 {
            let c = j * nx + i; let (lo, hi) = l.span[c]; let o = c * nz;
            let mut t = 0f32; for k in lo as usize..hi as usize { t += a[o + k] * b[o + k]; } s += t as f64;
        } s }).sum()
    }
    /// Level 0 holds the matrix and rhs `b` (destroyed). Solution in `sol`. Returns (iterations, relative residual).
    pub fn solve(&mut self, tol: f64, max: usize) -> (usize, f64) {
        self.lv[0].finish(); self.coarsen();
        // Active spans moved since the last solve: clear everything once, then only touch spans.
        for l in &mut self.lv { l.x.par_chunks_mut(1 << 16).for_each(|c| c.fill(0.0)); } self.p.par_chunks_mut(1 << 16).for_each(|c| c.fill(0.0));
        std::mem::swap(&mut self.res, &mut self.lv[0].b);
        self.sol.par_chunks_mut(1 << 16).for_each(|c| c.fill(0.0));
        let r0 = Mg::dot(&self.lv[0], &self.res, &self.res).sqrt();
        if r0 < 1e-12 { std::mem::swap(&mut self.res, &mut self.lv[0].b); return (0, 0.0); }
        let mut rz = 0.0; let mut rel = 1.0; let mut it = 0;
        while it < max {
            let (rp, l) = (&self.res, &mut self.lv[0]);
            let bp = Ptr::of(&mut l.b); columns(l, |o, lo, hi, _| unsafe { bp.sl(o + lo, hi - lo).copy_from_slice(&rp[o + lo..o + hi]) });
            self.vcycle(0);
            let l = &self.lv[0]; let z = &l.x;
            let n = Mg::dot(l, &self.res, z); let beta = if it == 0 { 0.0 } else { (n / rz) as f32 }; rz = n;
            let (pp, qp) = (Ptr::of(&mut self.p), Ptr::of(&mut self.q)); let len = z.len();
            columns(l, |o, lo, hi, _| { let p = unsafe { pp.sl(o + lo, hi - lo) }; let z = &z[o + lo..o + hi];
                let inv = &l.inv[o + lo..o + hi];
                for k in 0..hi - lo { p[k] = if inv[k] > 0.0 { z[k] + if beta == 0.0 { 0.0 } else { beta * p[k] } } else { 0.0 }; } });
            // `p` outside spans must read as zero: coefficients there are zero, so stale values are harmless.
            columns(l, |o, lo, hi, _| { let mut t = [0f32; 512]; let p = view(pp, len); offdiag(l, p, o, lo, hi, &mut t);
                let q = unsafe { qp.sl(o + lo, hi - lo) }; let (p, d) = (&p[o + lo..o + hi], &l.d[o + lo..o + hi]);
                for k in 0..hi - lo { q[k] = d[k] * p[k] - t[k]; } });
            let al = (rz / Mg::dot(l, &self.p, &self.q)) as f32;
            let (sp, rp) = (Ptr::of(&mut self.sol), Ptr::of(&mut self.res)); let (p, q) = (&self.p, &self.q);
            columns(l, |o, lo, hi, _| { let (s, r) = unsafe { (sp.sl(o + lo, hi - lo), rp.sl(o + lo, hi - lo)) };
                let (p, q) = (&p[o + lo..o + hi], &q[o + lo..o + hi]);
                for k in 0..hi - lo { s[k] += al * p[k]; r[k] -= al * q[k]; } });
            it += 1; rel = Mg::dot(&self.lv[0], &self.res, &self.res).sqrt() / r0;
            if rel < tol { break; }
        }
        std::mem::swap(&mut self.res, &mut self.lv[0].b);
        (it, rel)
    }
}
