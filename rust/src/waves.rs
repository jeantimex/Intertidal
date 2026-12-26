//! Incoming sea state, prescribed only in the open-water bands on the domain's front and right edges.
use crate::math::*;
use crate::terrain::*;

pub struct Waves { chop: Vec<[f32; 6]> } // kx, ky, k, omega, amp, phase
const DIR: (f32, f32) = (-0.42, 0.907);
/// (arrival time at the band, amplitude, duration)
const SURGES: &[(f32, f32, f32)] = &[(-1.15, 0.035, 0.17), (-0.02, 0.052, 0.16), (1.52, 0.066, 0.17), (3.05, 0.024, 0.16), (4.42, 0.055, 0.17), (5.75, 0.030, 0.16), (6.85, 0.034, 0.16)];

impl Waves {
    pub fn new() -> Waves {
        let mut r = Rng::new(77);
        let chop = (0..18).map(|i| {
            let lam = 0.10 * (1.0 + 4.5 * (i as f32 / 17.0).powf(1.5)) * (1.0 + 0.1 * r.s());
            let k = std::f32::consts::TAU / lam; let a = 1.15 * r.s();
            let (c, s) = (a.cos(), a.sin());
            let (dx, dy) = (DIR.0 * c - DIR.1 * s, DIR.0 * s + DIR.1 * c);
            [dx * k, dy * k, k, (9.81 * k * (k * 0.3).tanh()).sqrt(), 0.0085 * lam, r.f() * 6.283]
        }).collect();
        Waves { chop }
    }
    /// Surface height, and velocity at p.
    pub fn eval(&self, p: V3, t: f32) -> (f32, V3) {
        let h0 = 0.28f32; let c = (9.81 * h0).sqrt();
        let along = ((p.x - 1.5) * DIR.0 + (p.y - 0.15) * DIR.1) / c;
        let long = |t: f32| {
            let s = t - along; let mut e = 0.016 * (s * 5.1 + 0.6).sin() + 0.009 * (s * 8.3).sin();
            for &(t0, a, w) in SURGES {
                let g = |x: f32| { let q = 1.0 / x.clamp(-20.0, 20.0).cosh(); q * q };
                e += a * g((s - t0) / w) - 0.30 * a * g((s - t0 + 2.6 * w) / (1.5 * w)) - 0.15 * a * g((s - t0 - 3.0 * w) / (1.6 * w));
            }
            e
        };
        let e = long(t); let de = (long(t + 0.004) - long(t - 0.004)) / 0.008;
        let u = c * e / (h0 + e);
        let mut eta = SEA + e; let rel = ((p.z - (SEA - h0)) / (h0 + e)).clamp(0.0, 1.1);
        let mut v = v3(DIR.0 * u, DIR.1 * u, de * rel);
        let dz = (p.z - eta).min(0.0);
        for q in &self.chop {
            let ph = q[0] * p.x + q[1] * p.y - q[3] * t + q[5]; let (s, co) = ph.sin_cos();
            eta += q[4] * co; let a = q[4] * q[3] * (q[2] * dz).exp();
            v += v3(q[0] / q[2] * a * co, q[1] / q[2] * a * co, a * s);
        }
        (eta, v)
    }
    /// Velocity component `a` for a whole vertical column: calls f(k, u) for k in 0..nz.
    pub fn column(&self, x: f32, y: f32, z0: f32, dz: f32, nz: usize, a: usize, t: f32, mut f: impl FnMut(usize, f32)) -> f32 {
        // Long-wave part is linear in z below the surface; chop decays exponentially.
        let (eta, _) = self.eval(v3(x, y, SEA), t); let sel = |v: V3| v.arr()[a];
        let (lo, hi) = (sel(self.long(x, y, SEA - 0.28, t)), sel(self.long(x, y, SEA, t)));
        let m = self.chop.len(); let mut amp = [0f32; 32]; let mut st = [0f32; 32];
        for (i, q) in self.chop.iter().enumerate() { let ph = q[0] * x + q[1] * y - q[3] * t + q[5]; let (s, c) = ph.sin_cos();
            let g = q[4] * q[3] * match a { 0 => q[0] / q[2] * c, 1 => q[1] / q[2] * c, _ => s };
            amp[i] = g * (q[2] * (z0 - eta)).exp(); st[i] = (q[2] * dz).exp(); }
        let top = ((eta - z0) / dz).floor().max(0.0) as usize;
        for k in 0..nz { let z = z0 + k as f32 * dz; let mut u = lerp(lo, hi, ((z - SEA + 0.28) / 0.28).clamp(0.0, 1.3));
            for i in 0..m { u += amp[i]; if k < top { amp[i] *= st[i]; } } f(k, u); }
        eta
    }
    fn long(&self, x: f32, y: f32, z: f32, t: f32) -> V3 { Waves { chop: vec![] }.eval(v3(x, y, z), t).1 }
    /// Relaxation weight: 1 at the open edges, 0 in the free interior.
    #[inline] pub fn band(p: V3) -> f32 { smooth(0.24, 0.05, p.y).max(smooth(DOMAIN[0] - 0.20, DOMAIN[0] - 0.05, p.x)) }
}
