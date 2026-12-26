//! CPU renderer. One geometry buffer per frame feeds every pass, so Beauty and Clay match pixel for pixel.
use crate::bricks::*; use crate::cache::*; use crate::math::*; use crate::terrain::*;
use rayon::prelude::*; use std::{io::Write, process::*, time::Instant};

const SPP_MAX: usize = 8;
const JIT: [(f32, f32); SPP_MAX] = [(0.375, 0.125), (0.875, 0.375), (0.125, 0.625), (0.625, 0.875), (0.25, 0.375), (0.75, 0.125), (0.5, 0.75), (0.95, 0.65)];
const EYE: V3 = v3(0.95, -0.35, 1.0);
pub struct Cam { w: usize, h: usize, fwd: V3, up: V3, right: V3, ty: f32, px: f32 }
impl Cam {
    fn new(w: usize) -> Cam { let h = w * 9 / 16; let p = 28f32.to_radians(); let ty = 12.5f32.to_radians().tan();
        Cam { w, h, fwd: v3(0.0, p.cos(), -p.sin()), up: v3(0.0, p.sin(), p.cos()), right: v3(1.0, 0.0, 0.0), ty, px: 2.0 * ty / h as f32 } }
    #[inline] fn ray(&self, x: f32, y: f32) -> V3 { (self.fwd + self.right * ((x - self.w as f32 * 0.5) * self.px) + self.up * ((self.h as f32 * 0.5 - y) * self.px)).norm() }
    /// Pixel x, y and view depth along the forward axis.
    #[inline] fn project(&self, p: V3) -> (f32, f32, f32) { let d = p - EYE; let z = d.dot(self.fwd); (d.dot(self.right) / (z * self.px) + self.w as f32 * 0.5, self.h as f32 * 0.5 - d.dot(self.up) / (z * self.px), z) }
}
fn sun() -> V3 { v3(-0.30, 0.62, 0.86).norm() }
const SUN: V3 = v3(4.95, 4.75, 4.4);

/// Broken, bright marine cloud with darker blue gaps.
fn sky(d: V3) -> V3 {
    let z = d.z.max(0.0); let base = mix(v3(0.42, 0.52, 0.62), v3(0.13, 0.22, 0.36), smooth(0.0, 0.7, z));
    let q = v3(d.x / (z + 0.25), d.y / (z + 0.25), 0.0) * 1.3; let c = smooth(-0.12, 0.38, fbm(q + splat(4.0), 4));
    let s = d.dot(sun()).max(0.0);
    let mut l = mix(base, v3(0.86, 0.90, 0.95), 0.75 * c) + v3(1.0, 0.92, 0.8) * (0.5 * s.powi(24));
    if d.z < 0.0 { l = l * (1.0 + d.z * 3.0).max(0.12); } l
}
/// Prefiltered sky for diffuse light.
#[inline] fn ambient(n: V3) -> V3 { mix(v3(0.10, 0.12, 0.13), v3(0.44, 0.51, 0.60), 0.5 + 0.5 * n.z) }
#[inline] fn ggx(n: V3, v: V3, l: V3, a: f32) -> f32 { let h = (v + l).norm(); let (nh, nl, nv) = (n.dot(h).max(0.0), n.dot(l).max(0.0), n.dot(v).max(0.02)); let a2 = a * a; let d = nh * nh * (a2 - 1.0) + 1.0;
    let k = a * 0.5; a2 / (3.1416 * d * d) * nl / (4.0 * (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)) }
#[inline] fn schlick(c: f32, f0: f32) -> f32 { let x = 1.0 - c.clamp(0.0, 1.0); let x2 = x * x; f0 + (1.0 - f0) * x2 * x2 * x }
#[inline] fn reflect(d: V3, n: V3) -> V3 { d - n * (2.0 * d.dot(n)) }

/// Static rock data for one primary sample. Camera and rock never move, so this is traced once.
#[derive(Clone, Copy, Default)] struct RockS { t: f32, n: [i8; 3], fine: [i8; 3], alb: [u8; 3], ao: u8, sun: u8, rough: u8 }
fn pk(n: V3) -> [i8; 3] { [(n.x * 127.0) as i8, (n.y * 127.0) as i8, (n.z * 127.0) as i8] }
fn upk(n: [i8; 3]) -> V3 { v3(n[0] as f32, n[1] as f32, n[2] as f32).norm() }

fn rock_albedo(p: V3, m: f32) -> V3 {
    let a = fbm(p * 11.0 + splat(2.0), 4); let g = fbm(p * 60.0, 3); let f = noise(p * 800.0);
    let slab = mix(v3(0.050, 0.056, 0.072), v3(0.096, 0.103, 0.122), smooth(-0.3, 0.4, a + 0.5 * g));
    let crust = mix(v3(0.020, 0.021, 0.023), v3(0.052, 0.050, 0.043), smooth(-0.1, 0.5, g + 0.4 * a));
    let c = mix(slab, crust, m) * (1.0 + 0.30 * f);
    // Rusty mineral veins.
    mix(c, v3(0.095, 0.068, 0.045), 0.35 * smooth(0.25, 0.5, fbm(p * 7.0 + splat(30.0), 3)))
}

pub struct Scene { rock: RockGrid, cam: Cam, g: Vec<RockS>, spp: usize }
pub struct Fr { liq: Liquid, wet: Vec<u8>, wn: [usize; 3], wdx: f32, bub: Vec<f32>, bn: [usize; 3], t: f32 }
#[derive(Clone, Copy, Default)] struct Gs { t: f32, n: V3, water: bool }

fn grid(v: &[f32], n: [usize; 3], q: V3) -> f32 {
    let c = |a: f32, m: usize| a.clamp(0.0, m as f32 - 1.001); let q = v3(c(q.x, n[0]), c(q.y, n[1]), c(q.z, n[2])); let (i, j, k) = (q.x as usize, q.y as usize, q.z as usize); let (x, y, z) = (q.x - i as f32, q.y - j as f32, q.z - k as f32);
    let g = |i: usize, j: usize| { let o = (j * n[0] + i) * n[2] + k; lerp(v[o], v[o + 1], z) }; lerp(lerp(g(i, j), g(i + 1, j), x), lerp(g(i, j + 1), g(i + 1, j + 1), x), y)
}
impl Fr {
    fn wetness(&self, p: V3) -> f32 { let n = self.wn; let q = p * (1.0 / self.wdx) - splat(0.5); let (i0, j0, k0) = (fl(q.x), fl(q.y), fl(q.z)); let mut s = 0.0;
        for c in 0..8 { let (a, b, d) = (c & 1, c >> 1 & 1, c >> 2); let (i, j, k) = ((i0 + a).clamp(0, n[0] as i32 - 1) as usize, (j0 + b).clamp(0, n[1] as i32 - 1) as usize, (k0 + d).clamp(0, n[2] as i32 - 1) as usize);
            let w = |o: i32, f: f32| if o == 0 { 1.0 - f } else { f }; s += self.wet[(j * n[0] + i) * n[2] + k] as f32 * w(a, q.x - i0 as f32) * w(b, q.y - j0 as f32) * w(d, q.z - k0 as f32); } s / 255.0 }
    fn bubbles(&self, p: V3) -> f32 { grid(&self.bub, self.bn, p * (1.0 / BV) - splat(0.5)) }
}
const BV: f32 = 0.012;

/// Capillary-gravity ripples below solver resolution: slope of the surface at (x, y).
fn ripples(p: V3, t: f32) -> (f32, f32) {
    let w = p + v3(noise(v3(p.x * 9.0, p.y * 9.0, t * 0.9)), noise(v3(p.x * 9.0 + 40.0, p.y * 9.0, t * 0.9)), 0.0) * 0.010;
    let gust = 0.35 + 0.9 * smooth(-0.35, 0.45, noise(v3(p.x * 5.0 - t * 0.5, p.y * 5.0 + t * 0.7, 3.0)));
    let (mut sx, mut sy) = (0.0, 0.0);
    for i in 0..13 { let h = hash1(i * 7 + 3); let g = hash1(i * 13 + 5); let lam = 0.0048 * 1.20f32.powi(i as i32) * (0.9 + 0.2 * h); let k = 6.2832 / lam;
        let a = 1.75 + 4.4 * (g - 0.5); let (s, c) = a.sin_cos(); let om = (9.81 * k + 7.3e-5 * k * k * k).sqrt();
        let ph = (w.x * c + w.y * s) * k - om * t + h * 40.0; let sl = 0.066 * ph.cos(); sx += sl * c; sy += sl * s; }
    (sx * gust, sy * gust)
}

impl Scene {
    fn new(w: usize, spp: usize, vox: f32) -> Scene {
        let cam = Cam::new(w); let t0 = Instant::now();
        let rock = RockGrid::bake(v3(-0.95, -0.3, 0.0), v3(2.95, 3.3, 0.96), vox, |c| { let (x, y, z) = cam.project(c); let m = 0.13 * cam.w as f32; z > 0.1 && x > -m && x < cam.w as f32 + m && y > -m && y < cam.h as f32 + m * 1.5 }, field);
        let mut s = Scene { rock, cam, g: vec![], spp };
        let (rock, cam) = (&s.rock, &s.cam); let sd = sun(); let px = cam.px;
        s.g = (0..cam.w * cam.h * spp).into_par_iter().with_min_len(4096).map(|i| {
            let (p, q) = (i / spp, i % spp); let d = cam.ray((p % cam.w) as f32 + JIT[q].0, (p / cam.w) as f32 + JIT[q].1);
            let Some(t) = rock.trace(EYE, d, 0.2, 6.0) else { return RockS { t: 1e9, ..Default::default() } };
            let x = EYE + d * t; let n = rock.normal(x, vox * 0.8); let m = rough_mask(x); let o = x + n * (vox * 1.5);
            // Grain below voxel size, faded once it drops under a pixel.
            let e = (px * t).max(0.0003); let amp = lerp(0.75, 1.0, m); let b = |p: V3| 0.6 * noise(p * 700.0) + 0.55 * noise(p * 1500.0);
            let c = b(x); let gr = v3(b(x + v3(e, 0., 0.)) - c, b(x + v3(0., e, 0.)) - c, b(x + v3(0., 0., e)) - c) * (0.0009 / e); let fine = (n - (gr - n * gr.dot(n)) * amp).norm();
            let mut r = Rng::new(i as u64); let (mut ao, k) = (0.0, 6);
            let tn = if n.z.abs() < 0.9 { v3(0., 0., 1.) } else { v3(1., 0., 0.) }.cross(n).norm(); let bn = n.cross(tn);
            for a in 0..k { let u = (a as f32 + r.f()) / k as f32; let ph = 6.283 * r.f(); let l = tn * (u.sqrt() * ph.cos()) + bn * (u.sqrt() * ph.sin()) + n * (1.0 - u).sqrt();
                if let Some(h) = rock.trace(o, l, 0.0005, 0.16) { ao += smooth(0.0, 0.16, h) * 0.8; } else { ao += 1.0; } }
            let sun = rock.trace(o, sd, 0.0005, 1.2).is_none(); let al = rock_albedo(x, m);
            RockS { t, n: pk(n), fine: pk(fine), alb: [(al.x * 600.0) as u8, (al.y * 600.0) as u8, (al.z * 600.0) as u8], ao: (ao / k as f32 * 255.0) as u8, sun: sun as u8 * 255, rough: (m * 255.0) as u8 }
        }).collect();
        eprintln!("rock bake + static visibility: {:.1}s", t0.elapsed().as_secs_f32()); s
    }
    fn frame(&self, f: &Frame, t: f32) -> Fr {
        let n = [(DOMAIN[0] / f.dx).round() as usize, (DOMAIN[1] / f.dx).round() as usize, (DOMAIN[2] / f.dx).round() as usize];
        let wn = [n[0] / 2 + 1, n[1] / 2 + 1, n[2] / 2 + 1]; let bn = [(DOMAIN[0] / BV) as usize + 2, (DOMAIN[1] / BV) as usize + 2, (DOMAIN[2] / BV) as usize + 2];
        // Submerged bubbles -> number density (per cm^3 of water).
        let mut b = vec![0f32; bn[0] * bn[1] * bn[2]]; for q in &f.foam { if q.kind != 2 { continue; } let p = q.x.map(|a| (a as f32 * (2.1 / 65535.0) / BV - 0.5).max(0.0)); let i = p.map(|a| a as usize); let fr = [p[0] - i[0] as f32, p[1] - i[1] as f32, p[2] - i[2] as f32];
            for c in 0..8 { let (x, y, z) = (c & 1, c >> 1 & 1, c >> 2); let w = |o: usize, f: f32| if o == 0 { 1.0 - f } else { f }; b[(((i[1] + y).min(bn[1] - 1)) * bn[0] + (i[0] + x).min(bn[0] - 1)) * bn[2] + (i[2] + z).min(bn[2] - 1)] += w(x, fr[0]) * w(y, fr[1]) * w(z, fr[2]); } }
        let k = 1.0 / (BV * 100.0).powi(3); b.par_iter_mut().for_each(|v| *v *= k);
        Fr { liq: Liquid::new(f, n), wet: f.wet.clone(), wn, wdx: f.dx * 2.0, bub: b, bn, t }
    }

    /// Cheap rock radiance for reflected / refracted rays.
    fn rock_far(&self, x: V3) -> V3 { let n = self.rock.normal(x, 0.003); let m = rough_mask(x); let a = rock_albedo(x, m) * 0.75; a * (ambient(n) * 0.55 + SUN * (n.dot(sun()).max(0.0) * 0.25)) }

    fn shade_rock(&self, g: &RockS, x: V3, d: V3, fr: &Fr) -> V3 {
        let (n, fine) = (upk(g.n), upk(g.fine)); let v = -d; let m = g.rough as f32 / 255.0; let ao = g.ao as f32 / 255.0; let ao = ao * ao * 0.35 + ao * 0.65;
        let w0 = fr.wetness(x + n * 0.008); let wet = smooth(0.12, 0.55, w0 + 0.22 * noise(x * 38.0) + 0.10 * noise(x * 120.0));
        let mut alb = v3(g.alb[0] as f32, g.alb[1] as f32, g.alb[2] as f32) * (1.0 / 600.0); alb = alb * lerp(0.52, 0.22, wet);
        let s = g.sun as f32 / 255.0; let l = sun();
        let mut c = alb * (ambient(fine) * ao + SUN * (fine.dot(l).max(0.0) * s));
        // Water film: sharp glints from tiny facets, soft sheen from the smooth film.
        let nw = (n * 0.2 + fine * 0.8).norm(); let r = reflect(d, nw); let fz = schlick(nw.dot(v), 0.022);
        let occ = ao * smooth(-0.25, 0.35, r.dot(n)); c += sky(r) * (fz * wet * occ * 0.6);
        // Droplet-sized facets: each ~1.6 mm patch has its own tilt, so glints are sparse and distinct.
        let cs = x * 430.0 + v3(noise(x * 300.0), noise(x * 300.0 + splat(9.0)), noise(x * 300.0 + splat(19.0))) * 0.9; let hh = hash3(fl(cs.x), fl(cs.y), fl(cs.z)); let u = |s: u32| ((hh >> s) & 1023) as f32 / 511.5 - 1.0;
        let nf = (n * 0.8 + fine * 0.2 + v3(u(0), u(10), u(20)) * 0.45).norm(); let clump = smooth(-0.25, 0.35, noise(x * 21.0));
        c += SUN * (s.max(0.55) * wet * clump * (ggx(nf, v, l, 0.05) * 0.9 + ggx(nw, v, l, 0.25) * 0.14) * schlick((v + l).norm().dot(v), 0.025));
        c += SUN * (s * (1.0 - wet) * ggx(fine, v, l, 0.55) * 0.035);
        c
    }

    fn shade_water(&self, x: V3, n0: V3, d: V3, t_rock: f32, t: f32, fr: &Fr) -> V3 {
        let liq = &fr.liq; let px = self.cam.px * t; let l = sun();
        let (sx, sy) = ripples(x, fr.t); let k = n0.z.max(0.0); let mut n = (n0 - v3(sx, sy, 0.0) * k).norm(); if n.dot(d) > -0.03 { n = (n - d * (n.dot(d) + 0.03)).norm(); }
        let v = -d; let nv = n.dot(v); let fz = schlick(nv, 0.02);
        // Reflection
        let r = reflect(d, n); let o = x + n * 0.004;
        let refl = match self.rock.trace(o, r, 0.002, 1.2) { Some(h) => self.rock_far(o + r * h), None => sky(r) };
        // Refraction, eta = 1/1.333
        let e = 0.75; let c2 = (1.0 - e * e * (1.0 - nv * nv)).sqrt(); let q = (d * e + n * (e * nv - c2)).norm(); let o = x - n * 0.003;
        let tr = self.rock.trace(o, q, 0.0, 1.5).unwrap_or(if o.z > 0.0 && q.z < 0.0 { (o.z / -q.z).min(1.5) } else { 1.5 });
        let mut te = liq.exit(o, q, 0.006, tr);
        // Ignore tiny air gaps from surface roughness; the ray stays in the same body of water.
        if let Some(a) = te { if liq.enter(o, q, a + 0.003, (a + 0.03).min(tr)).is_some() { te = None; } }
        let len = te.unwrap_or(tr); let end = o + q * len;
        let behind = if let Some(te) = te { // Thin crest or sheet: look out the back.
            let y = o + q * (te + 0.004); if let Some(h) = self.rock.trace(y, d, 0.0, 1.5) { if let Some(h2) = liq.enter(y, d, 0.004, h) { let p2 = y + d * h2; let n2 = liq.normal(p2); let (a, b) = ripples(p2, fr.t); let n2 = (n2 - v3(a, b, 0.0) * n2.z.max(0.0)).norm(); let f2 = schlick(-n2.dot(d), 0.02);
                let b2 = fr.bubbles(p2 - n2 * 0.01) * 0.36; let dp = self.rock.trace(p2, (d * 0.75 - n2 * 0.35).norm(), 0.002, 0.5).unwrap_or(0.5);
                sky(reflect(d, n2)) * f2 + mix(v3(0.030, 0.050, 0.045), v3(0.008, 0.045, 0.058), smooth(0.0, 0.25, dp)) + v3(0.16, 0.26, 0.28) * (b2 / (b2 + 25.0)) } else { self.rock_far(y + d * h) } } else { sky(d) } } 
        else if tr < 1.49 { let dep = (x.z - end.z).max(0.0); let ca = { let (a, b) = ripples(end * 0.8 + v3(3.0, 1.0, 0.0), fr.t); 1.0 + 3.5 * (0.10 - (a + b).abs()).max(-0.1) };
            self.rock_far(end) * 0.85 * (SIG * -(dep * 0.8)).exp() * ca } else { splat(0.0) };
        // In-scatter: clear green-blue water plus milky light from entrained bubbles.
        let js = |a: f32, s: f32| hash1((x.x * a) as u32 ^ ((x.y * s) as u32) << 9) - 0.5; let ls = (l + v3(js(9e4, 7e4), js(7e4, 9e4), js(8e4, 6e4)) * 0.10).norm();
        let sunlit = if self.rock.trace(x + n0 * 0.004, ls, 0.003, 1.0).is_none() { 1.0 } else { 0.30 };
        let mut lum = splat(0.0); let mut tr3 = splat(1.0); let steps = 7; let far = len.min(0.45); let j = hash1((x.x * 7e4) as u32 ^ ((x.y * 9e4) as u32) << 8);
        for i in 0..steps { let a = (i as f32 + j) / steps as f32; let (s, ds) = (far * a * a, far * (2.0 * a + 0.05) / steps as f32); let p = o + q * s;
            let b = fr.bubbles(p) * 0.36; let b = b / (1.0 + 0.012 * b); let dep = (x.z - p.z).max(0.0);
            let li = (SIG * -(dep * 0.9)).exp() * (0.42 + 0.95 * sunlit);
            let ext = SIG + splat(b); let a = (ext * -ds).exp();
            let src = (v3(0.030, 0.235, 0.330) * 0.17 + v3(0.62, 0.90, 0.95) * (b * 0.24)) * li / ext;
            lum += tr3 * src * (splat(1.0) - a); tr3 = tr3 * a; }
        let rest = (len - far).max(0.0); tr3 = tr3 * (SIG * -rest).exp();
        let mut c = refl * fz + (lum + behind * tr3) * (1.0 - fz);
        c += SUN * (sunlit * ggx(n, v, l, 0.034 + 0.014 * (px / 0.0004)) * schlick((v + l).norm().dot(v), 0.02) * 0.23);
        c
    }
}
const SIG: V3 = v3(17.0, 7.0, 6.2);

/// Screen-space foam: accumulated coverage of surface foam particles.
fn splat_foam(cam: &Cam, f: &Frame, depth: &[f32]) -> Vec<f32> {
    let (w, h) = (cam.w, cam.h); const T: usize = 32; let rows = h.div_ceil(T); 
    let pr: Vec<(f32, f32, f32, f32, f32)> = f.foam.par_iter().filter_map(|q| {
        let p = v3(q.x[0] as f32, q.x[1] as f32, q.x[2] as f32) * (2.1 / 65535.0); let (x, y, z) = cam.project(p); if z < 0.2 || x < -20.0 || y < -20.0 || x > w as f32 + 20.0 || y > h as f32 + 20.0 { return None; }
        let fade = 0.62 * (q.life as f32 / 28.0).min(1.0) * if q.kind == 2 { 0.55 } else { 1.0 };
        let r = q.r as f32 * 1e-5 * (0.6 + 0.8 * q.rnd as f32 / 255.0); Some((x, y, z, (r * 1.55 / (z * cam.px)).max(0.7), fade)) }).collect();
    let mut bins: Vec<Vec<u32>> = vec![vec![]; rows];
    for (i, p) in pr.iter().enumerate() { let a = ((p.1 - p.3) / T as f32).max(0.0) as usize; let b = (((p.1 + p.3) / T as f32).max(0.0) as usize).min(rows - 1); for r in a..=b { if r < rows { bins[r].push(i as u32); } } }
    let mut d = vec![0f32; w * h];
    d.par_chunks_mut(w * T).enumerate().for_each(|(b, out)| for &i in &bins[b] { let (x, y, z, r, a) = pr[i as usize]; let ir = 1.0 / (r * r);
        let (y0, y1) = (((y - r).ceil().max(0.0) as usize).max(b * T), ((y + r).floor().max(0.0) as usize + 1).min((b * T + T).min(h))); let (x0, x1) = ((x - r).ceil().max(0.0) as usize, ((x + r).floor().max(0.0) as usize + 1).min(w));
        for yy in y0..y1 { for xx in x0..x1 { let q = 1.0 - ((xx as f32 - x).powi(2) + (yy as f32 - y).powi(2)) * ir; if q <= 0.0 { continue; }
            let dz = z - depth[yy * w + xx]; // positive: under the visible surface
            let vis = if dz > 0.0 { (-dz * 190.0).exp() } else if dz < -0.02 { 0.0 } else { 1.0 }; out[(yy - b * T) * w + xx] += q * q * a * vis; } } });
    d
}
fn blur(a: &[f32], w: usize, r: usize) -> Vec<f32> { // separable box blur, two passes
    let h = a.len() / w; let k = 1.0 / (2 * r + 1) as f32; let mut t = vec![0f32; a.len()]; let mut o = vec![0f32; a.len()];
    t.par_chunks_mut(w).zip(a.par_chunks(w)).for_each(|(o, a)| for x in 0..w { let mut s = 0.0; for q in 0..=2 * r { s += a[(x + q).saturating_sub(r).min(w - 1)]; } o[x] = s * k; });
    o.par_chunks_mut(w).enumerate().for_each(|(y, o)| for q in 0..=2 * r { let s = &t[(y + q).saturating_sub(r).min(h - 1) * w..]; for x in 0..w { o[x] += s[x] * k; } }); o
}

#[derive(Clone, Copy, PartialEq)] pub enum Pass { Beauty, Clay, Particles, WetDepth }

impl Scene {
    fn render(&self, f: &Frame, t: f32, pass: Pass) -> Vec<u8> {
        let cam = &self.cam; let (w, h, spp) = (cam.w, cam.h, self.spp); let fr = self.frame(f, t); let fr = &fr; let vox = fr.liq.vox;
        // Geometry
        let gs: Vec<Gs> = (0..w * h * spp).into_par_iter().with_min_len(2048).map(|i| { let (p, q) = (i / spp, i % spp); let d = cam.ray((p % w) as f32 + JIT[q].0, (p / w) as f32 + JIT[q].1); let g = &self.g[i];
            match fr.liq.enter(EYE, d, 0.2, g.t.min(4.0)) { Some(t) if EYE.y + d.y * t < DOMAIN[1] - 2.0 * vox => Gs { t, n: fr.liq.normal(EYE + d * t), water: true }, _ => Gs { t: g.t, n: upk(g.n), water: false } } }).collect();
        // Foam relief lives in pixel space at the same resolution as the geometry.
        let depth: Vec<f32> = (0..w * h).into_par_iter().map(|p| { let g = &gs[p * spp]; if g.water { g.t * cam.ray((p % w) as f32 + JIT[0].0, (p / w) as f32 + JIT[0].1).dot(cam.fwd) } else { g.t.min(9.0) * 0.96 + 0.004 } }).collect();
        let foam = splat_foam(cam, f, &depth); let s1 = (w / 1920).max(1); let foam = blur(&foam, w, s1); let wide = blur(&foam, w, 5 * s1);
        let hgt = |i: usize| 0.0013 * (1.0 - (-foam[i] * 0.55).exp()) + 0.0075 * (1.0 - (-wide[i] * 0.30).exp());
        let img: Vec<V3> = (0..w * h).into_par_iter().with_min_len(512).map(|p| {
            let (x, y) = (p % w, p / w); let mut c = splat(0.0); let dep = depth[p]; let ps = cam.px * dep;
            let (xa, xb, ya, yb) = (x.max(1) - 1, (x + 1).min(w - 1), y.max(1) - 1, (y + 1).min(h - 1));
            let (gx, gy) = ((hgt(y * w + xb) - hgt(y * w + xa)) / (2.0 * ps), (hgt(ya * w + x) - hgt(yb * w + x)) / (2.0 * ps));
            for q in 0..spp { let g = &gs[p * spp + q]; let rs = &self.g[p * spp + q]; let d = cam.ray(x as f32 + JIT[q].0, y as f32 + JIT[q].1); let pos = EYE + d * g.t;
                // Foam coverage with a bubbly break-up; only on water or on just-washed rock.
                let mut a = 0.0; let mut nf = g.n;
                if foam[p] > 0.02 && g.t < 5.0 { let e = 1.0 + 0.25 * noise(pos * 210.0) + 0.35 * noise(pos * 520.0); let near = wide[p]; a = smooth(0.50, 1.50, foam[p] * e * lerp(0.35, 1.05, smooth(0.10, 0.75, near))) * if g.water { 1.0 } else { 0.6 };
                    let e = 0.0005; let b = |o: V3| noise((pos + o) * 330.0) + 0.6 * noise((pos + o) * 800.0); let b0 = b(splat(0.0)); let (bx, bz) = ((b(cam.right * e) - b0) / e, (b(cam.up * e) - b0) / e);
                    nf = (g.n - cam.right * (gx + bx * 0.0006).clamp(-1.6, 1.6) - cam.up * (gy + bz * 0.0006).clamp(-1.6, 1.6)).norm(); }
                let l = sun();
                let s = match pass {
                    Pass::Beauty => {
                        let base = if g.t > 6.0 { mix(v3(0.10, 0.19, 0.27), v3(0.22, 0.32, 0.40), smooth(-0.3, 0.3, noise(d * 160.0))) } else if g.water && a < 0.995 { self.shade_water(pos, g.n, d, rs.t, g.t, fr) } else if !g.water { self.shade_rock(rs, pos, d, fr) } else { splat(0.0) };
                        if a > 0.0 { let sh = if g.water { if self.rock.trace(pos + g.n * 0.006, l, 0.003, 1.0).is_none() { 1.0 } else { 0.18 } } else { rs.sun as f32 / 255.0 };
                            let thick = 1.0 - (-wide[p] * 0.7).exp(); let cav = (0.50 + 0.75 * (hgt(p) - 0.0025) / 0.0060).clamp(0.42, 1.0);
                            let fc = mix(v3(0.40, 0.56, 0.62), v3(0.76, 0.81, 0.86), thick) * (ambient(nf) * (0.95 * cav) + SUN * ((nf.dot(l) * 0.9 + 0.1).max(0.0) * 0.200 * sh)); mix(base, fc, a * (0.80 + 0.2 * thick)) } else { base }
                    }
                    Pass::Clay => { if g.t > 6.0 { splat(0.13) } else {
                        let (n, ao, alb) = if g.water { let ao = (0.45 + 0.55 * fr.liq.phi(pos + g.n * (1.7 * vox)) / (1.7 * vox)).clamp(0.3, 1.0); (nf, ao, lerp(0.30, 0.56, a)) } else { let m = rs.rough as f32 / 255.0; ((g.n * 0.6 + upk(rs.fine) * 0.4).norm(), rs.ao as f32 / 255.0, lerp(lerp(0.165, 0.085, m), 0.5, a)) };
                        let ks = v3(-0.55, -0.25, 0.80).norm(); splat(alb * ao * (0.50 + 0.22 * n.z + 0.62 * n.dot(ks).max(0.0))) } }
                    Pass::WetDepth => { if g.t > 6.0 { splat(0.0) } else if g.water { let dd = { let o = pos - g.n * 0.003; let q = (d * 0.75 + g.n * -0.35).norm(); self.rock.trace(o, q, 0.0, 0.8).unwrap_or(0.8) * -q.z }; let u = (dd / 0.30).clamp(0.0, 1.0); let sh = 0.6 + 0.4 * g.n.dot(l).max(0.0);
                            mix(mix(v3(0.75, 0.95, 0.75), v3(0.02, 0.42, 0.50), smooth(0.0, 0.45, u)), v3(0.015, 0.04, 0.16), smooth(0.35, 1.0, u)) * sh } else { let wt = fr.wetness(pos + g.n * 0.008); let ao = 0.35 + 0.65 * rs.ao as f32 / 255.0; mix(v3(0.10, 0.085, 0.075), v3(0.95, 0.36, 0.05), smooth(0.05, 0.95, wt)) * ao } }
                    Pass::Particles => { if g.water { v3(0.004, 0.018, 0.035) * (0.6 + 0.8 * g.n.z.max(0.0)) } else { splat(0.010) * (rs.ao as f32 / 255.0) } }
                };
                c += v3(s.x.min(14.0), s.y.min(14.0), s.z.min(14.0)); }
            c * (1.0 / spp as f32)
        }).collect();
        let mut img = img;
        if pass == Pass::Particles { self.points(f, &depth, &mut img); }
        if pass != Pass::WetDepth { self.drops(f, &depth, &mut img, pass); }
        // Subtle lens glow on glints, vignette, filmic curve.
        let (lo, lw) = if pass == Pass::Beauty { let lw = w / 4; let lh = h / 4; let mut b = vec![[0f32; 3]; lw * lh]; b.par_iter_mut().enumerate().for_each(|(i, o)| { let (x, y) = (i % lw * 4, i / lw * 4); let mut s = splat(0.0); for a in 0..4 { for b in 0..4 { let c = img[(y + a) * w + x + b]; s += v3((c.x - 1.0).max(0.0), (c.y - 1.0).max(0.0), (c.z - 1.0).max(0.0)); } } *o = (s * (1.0 / 16.0)).arr(); });
            let r = (w / 960).max(1); let ch: Vec<Vec<f32>> = (0..3).map(|c| { let v: Vec<f32> = b.iter().map(|q| q[c]).collect(); blur(&blur(&v, lw, r), lw, r) }).collect(); (ch, lw) } else { (vec![], 1) };
        let mut out = vec![0u8; w * h * 3];
        out.par_chunks_mut(3 * w).enumerate().for_each(|(y, o)| for x in 0..w { let mut c = img[y * w + x];
            if !lo.is_empty() { let i = (y / 4).min(h / 4 - 1) * lw + (x / 4).min(lw - 1); c += v3(lo[0][i], lo[1][i], lo[2][i]) * 0.10; }
            let (u, v) = (x as f32 / w as f32 - 0.5, y as f32 / h as f32 - 0.5); c = c * (1.0 - 0.55 * (u * u + v * v));
            let dith = (hash3(x as i32, y as i32, 9) & 255) as f32 / 255.0 - 0.5;
            for (k, a) in c.arr().into_iter().enumerate() { let g = if pass == Pass::Beauty { let a = a * 1.02; let t = (a * (2.51 * a + 0.03)) / (a * (2.43 * a + 0.59) + 0.14); t.clamp(0.0, 1.0).powf(1.0 / 2.2) } else { a.clamp(0.0, 1.0).powf(1.0 / 2.2) }; o[x * 3 + k] = (g * 255.0 + 0.5 + dith * 0.7).clamp(0.0, 255.0) as u8; } });
        out
    }

    /// Airborne droplets: small lens-like ellipsoids stretched along screen motion.
    fn drops(&self, f: &Frame, depth: &[f32], img: &mut Vec<V3>, pass: Pass) {
        let cam = &self.cam; let (w, h) = (cam.w, cam.h); const T: usize = 32; let rows = h.div_ceil(T); let l = sun();
        let mut pr: Vec<(f32, f32, f32, f32, f32, f32, f32, u32)> = f.drops.par_iter().filter_map(|q| { let (x, y, z) = cam.project(q.x); if z < 0.25 { return None; } let k = 1.0 / (z * cam.px); let sh = 0.0011;
            let (vx, vy) = (q.v.dot(cam.right) * sh * k, -q.v.dot(cam.up) * sh * k); let r = (q.r * k * (0.45 + 0.75 * hash1(q.id ^ 77).powi(2))).max(0.5); let m = r * 2.0 + vx.abs() + vy.abs(); if x < -m || y < -m || x > w as f32 + m || y > h as f32 + m { return None; } Some((x, y, z, r, vx, vy, q.v.len(), q.id)) }).collect();
        pr.par_sort_unstable_by(|a, b| b.2.total_cmp(&a.2));
        let mut bins: Vec<Vec<u32>> = vec![vec![]; rows]; for (i, p) in pr.iter().enumerate() { let e = p.3 + p.5.abs() * 0.5 + 1.0; let a = ((p.1 - e) / T as f32).max(0.0) as usize; let b = (((p.1 + e) / T as f32).max(0.0) as usize).min(rows - 1); for r in a..=b { if r < rows { bins[r].push(i as u32); } } }
        let bg = img.clone();
        img.par_chunks_mut(w * T).enumerate().for_each(|(b, out)| for &i in &bins[b] { let (x, y, z, r, vx, vy, sp, id) = pr[i as usize]; let len = (vx * vx + vy * vy).sqrt(); let (ax, ay) = if len > 1e-3 { (vx / len, vy / len) } else { (1.0, 0.0) }; let half = len * 0.5; let e = r + half + 1.0;
            let thin = (r / (r + half * 0.6)).max(0.25);
            for yy in ((y - e).max(0.0) as usize).max(b * T)..((y + e).max(0.0) as usize + 1).min((b * T + T).min(h)) { for xx in (x - e).max(0.0) as usize..((x + e).max(0.0) as usize + 1).min(w) {
                if z > depth[yy * w + xx] + 0.001 { continue; } let (dx, dy) = (xx as f32 + 0.5 - x, yy as f32 + 0.5 - y); let (u, v) = (dx * ax + dy * ay, dy * ax - dx * ay); let u = u - u.clamp(-half, half);
                let d = (u * u + v * v).sqrt(); let cov = (r - d + 0.5).clamp(0.0, 1.0); if cov <= 0.0 { continue; }
                let (nu, nv) = (u / r, v / r); let nz = (1.0 - nu * nu - nv * nv).max(0.0).sqrt(); let (sx, sy) = (nu * ax - nv * ay, nu * ay + nv * ax); let n = (cam.right * sx - cam.up * sy - cam.fwd * nz).norm();
                let o = (yy - b * T) * w + xx;
                let (c, a) = match pass {
                    Pass::Beauty => { let dir = cam.ray(xx as f32, yy as f32); let fz = schlick(nz, 0.03); let q = ((yy as f32 - sy * r * 3.0).clamp(0.0, h as f32 - 1.0) as usize) * w + (xx as f32 - sx * r * 3.0).clamp(0.0, w as f32 - 1.0) as usize; let b = bg[q]; let b = v3(b.x.min(1.0), b.y.min(1.0), b.z.min(1.0));
                        let up = smooth(-0.2, 0.9, -n.z); // light gathered through the bottom of the drop
                        let c = b * 0.72 + sky(reflect(dir, n)) * (fz * 0.25) + v3(0.62, 0.72, 0.78) * (0.10 + 0.55 * up * up + 0.35 * hash1(id ^ 9).powi(3)) + SUN * (ggx(n, -dir, l, 0.20) * 0.10 + 0.05 * hash1(id ^ 5).powi(6)); (c, (0.45 + 0.4 * nz) * thin) }
                    Pass::Clay => { let ks = v3(-0.55, -0.25, 0.80).norm(); (splat(0.62 * (0.50 + 0.22 * n.z + 0.62 * n.dot(ks).max(0.0))), 1.0) }
                    _ => { let u = (sp / 3.0).clamp(0.0, 1.0); (mix(v3(1.0, 0.30, 0.04), v3(1.0, 0.92, 0.55), u) * (0.35 + 0.65 * nz) * (0.8 + 0.2 * hash1(id)), 1.0) } };
                out[o] = mix(out[o], c, cov * a); } } });
    }
    /// Raw whitewater particles, coloured by type.
    fn points(&self, f: &Frame, depth: &[f32], img: &mut [V3]) {
        let cam = &self.cam; let ip = Ptr::of(img); let k = 0.25 * (cam.w as f32 / 1920.0).powi(2).max(0.4); let add: Vec<(usize, V3)> = f.foam.par_iter().filter_map(|q| { let p = v3(q.x[0] as f32, q.x[1] as f32, q.x[2] as f32) * (2.1 / 65535.0); let (x, y, z) = cam.project(p); if x < 0.0 || y < 0.0 || x >= cam.w as f32 || y >= cam.h as f32 { return None; } let i = y as usize * cam.w + x as usize; if self.g[i * self.spp].t < z || z > depth[i] + 0.25 { return None; }
            let l = (q.life as f32 / 120.0).min(1.0); Some((i, if q.kind == 2 { v3(0.02, 0.22, 0.85) * 0.8 } else { mix(v3(0.02, 0.55, 0.60), v3(0.75, 1.0, 0.95), l) })) }).collect();
        for (i, c) in add { unsafe { *ip.at(i) += c * k; } }
    }
}

fn sink(out: &str, w: usize, h: usize, still: bool) -> Child {
    let mut c = Command::new("ffmpeg"); c.args(["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", &format!("{w}x{h}"), "-r", "30", "-i", "-"]);
    if still { c.args(["-frames:v", "1", out]); } else { c.args(["-vf", "scale=out_color_matrix=bt709:out_range=tv", "-c:v", "libx264", "-preset", "medium", "-crf", "15", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", out]); }
    c.stdin(Stdio::piped()).spawn().expect("ffmpeg not found on PATH")
}
pub fn run(cache: &str, frames: &str, pass: &str, w: usize, spp: usize, out: &str) {
    let list: Vec<usize> = if let Some((a, b)) = frames.split_once("..") { (a.parse().unwrap()..b.parse().unwrap()).collect() } else { frames.split(',').map(|a| a.parse().unwrap()).collect() };
    let spp = spp.clamp(1, SPP_MAX); if let Some(d) = std::path::Path::new(out).parent() { std::fs::create_dir_all(d).unwrap(); }
    let s = Scene::new(w, spp, if w > 2000 { 0.0011 } else { 0.0014 }); let still = out.contains('%'); let mut child = if still { None } else { Some(sink(out, w, s.cam.h, false)) };
    let t0 = Instant::now();
    for (i, &f) in list.iter().enumerate() {
        let fr = Frame::load(&format!("{cache}/f{f:04}.bin")); let t = f as f32 * crate::FPS_PHYS;
        let passes: Vec<(Pass, &str)> = match pass { "clay" => vec![(Pass::Clay, "clay")], "particles" => vec![(Pass::Particles, "particles")], "wetdepth" => vec![(Pass::WetDepth, "wetdepth")], "beauty" => vec![(Pass::Beauty, "beauty")], "all" => vec![(Pass::Beauty, "beauty"), (Pass::Clay, "clay"), (Pass::Particles, "particles"), (Pass::WetDepth, "wetdepth")],
            _ => vec![if (150..255).contains(&f) { (Pass::Clay, "film") } else { (Pass::Beauty, "film") }] };
        for (p, name) in passes { let img = s.render(&fr, t, p);
            if let Some(c) = &mut child { c.stdin.as_mut().unwrap().write_all(&img).unwrap(); } else { let mut c = sink(&out.replace("%p", name).replace("%03d", &format!("{f:03}")), w, s.cam.h, true); c.stdin.take().unwrap().write_all(&img).unwrap(); c.wait().unwrap(); } }
        if i % 10 == 0 || still { eprintln!("frame {f}  {:.2} s/frame", t0.elapsed().as_secs_f32() / (i + 1) as f32); }
    }
    if let Some(mut c) = child { drop(c.stdin.take()); assert!(c.wait().unwrap().success(), "ffmpeg failed"); }
}
