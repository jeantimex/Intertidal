//! Volcanic basalt inlet, as one 3D implicit field (negative inside rock).
//! The solver, the ray tracer and the wetness map all read this same field.
use crate::math::*;

pub const DOMAIN: [f32; 3] = [2.076, 1.74, 0.876];
pub const SEA: f32 = 0.34;

const LEFT: &[(f32, f32)] = &[(-1.5, -1.5), (0.56, -1.5), (0.62, 0.15), (0.70, 0.40), (0.84, 0.50), (0.905, 0.69), (0.87, 0.88), (0.77, 1.04), (0.63, 1.24), (0.46, 1.5), (0.3, 2.0), (0.2, 3.6), (-1.5, 3.6)];
const BUTT: &[(f32, f32)] = &[(1.05, 0.81), (1.16, 0.92), (1.215, 1.15), (1.28, 1.5), (1.4, 3.6), (0.4, 3.6), (0.48, 1.85), (0.70, 1.42), (0.86, 1.13), (0.95, 0.95)];
const BACK: &[(f32, f32)] = &[(1.1, 1.22), (1.3, 1.13), (1.45, 1.17), (1.62, 1.11), (1.85, 1.18), (3.5, 1.10), (3.5, 3.6), (1.1, 3.6)];

/// Signed distance to polygon, positive inside.
fn poly(v: &[(f32, f32)], x: f32, y: f32) -> f32 {
    let mut d = f32::MAX; let mut s = false; let n = v.len(); let mut j = n - 1;
    for i in 0..n {
        let (a, b) = (v[i], v[j]);
        let (ex, ey, wx, wy) = (b.0 - a.0, b.1 - a.1, x - a.0, y - a.1);
        let t = ((wx * ex + wy * ey) / (ex * ex + ey * ey)).clamp(0.0, 1.0);
        let (bx, by) = (wx - ex * t, wy - ey * t);
        d = d.min(bx * bx + by * by);
        if (a.1 > y) != (b.1 > y) && x < (b.0 - a.0) * (y - a.1) / (b.1 - a.1) + a.0 { s = !s; }
        j = i;
    }
    if s { d.sqrt() } else { -d.sqrt() }
}
fn smax(a: f32, b: f32, k: f32) -> f32 { let h = (k - (a - b).abs()).max(0.0) / k; a.max(b) + h * h * k * 0.25 }

/// Macro height of the coast, before 3D displacement.
fn height(x0: f32, y0: f32) -> f32 {
    let q = v3(x0 * 4.5, y0 * 4.5, 3.7);
    let x = x0 + 0.035 * noise(q); let y = y0 + 0.035 * noise(q + v3(31.0, 7.0, 0.0));
    let (dl, db, dk) = (poly(LEFT, x, y), poly(BUTT, x, y), poly(BACK, x, y));
    let near = dl.max(db).max(dk);
    // Sea bed climbs to the shore; gully floor climbs inland between the two rock masses.
    let mut bed = 0.06 + 0.13 * smooth(-0.7, 0.0, near);
    bed += 0.34 * smooth(1.0, 1.75, y + (0.9 - x) * 0.35) * smooth(1.3, 1.0, x);
    bed += 0.03 * noise(v3(x * 6.0, y * 6.0, 1.0));
    let w = |d: f32, wid: f32| smooth(-wid, wid * 0.55, d);
    let zl = 0.525 + 0.03 * smooth(0.75, 0.35, y) + 0.22 * smooth(0.0, 0.75, dl) + 0.05 * noise(v3(x * 3.0, y * 5.0, 9.0));
    let zb = 0.50 + 0.20 * smooth(0.0, 0.55, db) + 0.05 * smooth(1.0, 2.2, y);
    let zk = 0.450 + 0.05 * smooth(0.05, 0.12, dk) + 0.12 * smooth(0.2, 0.75, dk) + 0.03 * noise(v3(x * 5.0, y * 5.0, 4.0));
    let hl = lerp(bed, zl, w(dl, 0.085)); let hb = lerp(bed, zb, w(db, 0.060)); let hk = lerp(bed, zk, w(dk, 0.055));
    smax(smax(hl, hb, 0.03), hk, 0.03)
}

/// 0 = smooth slabby basalt, 1 = rough, algae-crusted basalt.
pub fn rough_mask(p: V3) -> f32 { smooth(-0.12, 0.16, fbm(p * v3(3.2, 4.6, 6.0) + v3(7.0, 1.0, 3.0), 4)) }

fn strata(q: V3, thick: f32, amp: f32, seed: i32) -> f32 {
    let s = q.dot(v3(0.27, -0.33, 0.905)) / thick + 0.9 * noise(q * 3.5 + splat(seed as f32));
    let n = s.floor(); let f = s - n;
    let h = |i: f32| (hash3(i as i32, seed, 5) >> 8) as f32 / 16777216.0 - 0.5;
    amp * lerp(h(n), h(n + 1.0), smooth(0.80, 1.0, f)) - amp * 0.35 * smooth(0.12, 0.0, f.min(1.0 - f))
}

pub fn displacement(p: V3) -> f32 {
    let q = p + v3(noise(p * 9.0), noise(p * 9.0 + splat(40.0)), noise(p * 9.0 + splat(80.0))) * 0.018;
    let m = rough_mask(p);
    let mut d = 0.050 * fbm(p * 5.0, 3);
    d += strata(q, 0.034, 0.022, 3) + strata(q, 0.0105, 0.0075, 11) * (1.0 - 0.4 * m) + strata(q, 0.0042, 0.0022, 19) * (1.0 - m);
    d += 0.014 * (ridged(q * v3(14.0, 17.0, 26.0), 3) - 0.35);
    let r = ridged(q * v3(58.0, 66.0, 90.0), 4) - 0.32;
    d += lerp(0.0034, 0.0110, m) * r;
    // Chipped, crumbling grain everywhere; clumped crust in the rough zones.
    d += lerp(0.0022, 0.0042, m) * (ridged(p * v3(170.0, 190.0, 240.0), 3) - 0.3) + 0.0018 * fbm(p * 110.0, 4);
    // Joints follow the bedding, broken up so they never read as continuous lines.
    let c = noise(q * v3(3.5, 6.0, 21.0) + splat(11.0)).abs(); let gate = smooth(-0.05, 0.25, noise(p * 13.0 + splat(4.0)));
    d - 0.009 * gate * smooth(0.030, 0.0, c)
}

/// Macro field with gradient-normalised distance.
fn macro_field(p: V3) -> f32 {
    let e = 0.004; let h = height(p.x, p.y);
    let (gx, gy) = ((height(p.x + e, p.y) - h) / e, (height(p.x, p.y + e) - h) / e);
    let mut g = (p.z - h) / (1.0 + gx * gx + gy * gy).sqrt();
    // A flat flake of basalt sticking out over the channel mouth.
    let c = p - v3(0.80, 0.80, 0.530); let c = v3(c.x * 0.96 + c.y * 0.28, c.y * 0.96 - c.x * 0.28, c.z + c.x * 0.12);
    let l = v3(c.x / 0.085, c.y / 0.050, c.z / 0.011).len();
    g = g.min((l - 1.0) * 0.011);
    g
}
pub fn field(p: V3) -> f32 {
    let g = macro_field(p);
    if g.abs() > 0.09 { return g - 0.045 * g.signum(); }
    g - displacement(p)
}
