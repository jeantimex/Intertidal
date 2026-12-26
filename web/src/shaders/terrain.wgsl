// The basalt inlet, ported from rust/src/terrain.rs. Negative inside rock.
var<private> LEFT: array<vec2f, 13> = array(vec2f(-1.5, -1.5), vec2f(0.56, -1.5), vec2f(0.62, 0.15), vec2f(0.70, 0.40), vec2f(0.84, 0.50), vec2f(0.905, 0.69), vec2f(0.87, 0.88), vec2f(0.77, 1.04), vec2f(0.63, 1.24), vec2f(0.46, 1.5), vec2f(0.3, 2.0), vec2f(0.2, 3.6), vec2f(-1.5, 3.6));
var<private> BUTT: array<vec2f, 10> = array(vec2f(1.05, 0.81), vec2f(1.16, 0.92), vec2f(1.215, 1.15), vec2f(1.28, 1.5), vec2f(1.4, 3.6), vec2f(0.4, 3.6), vec2f(0.48, 1.85), vec2f(0.70, 1.42), vec2f(0.86, 1.13), vec2f(0.95, 0.95));
var<private> BACK: array<vec2f, 8> = array(vec2f(1.1, 1.22), vec2f(1.3, 1.13), vec2f(1.45, 1.17), vec2f(1.62, 1.11), vec2f(1.85, 1.18), vec2f(3.5, 1.10), vec2f(3.5, 3.6), vec2f(1.1, 3.6));

fn edge(p: vec2f, a: vec2f, b: vec2f, acc: ptr<function, vec2f>) {
  let e = b - a; let w = p - a; let q = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
  (*acc).x = min((*acc).x, dot(q, q));
  if ((a.y > p.y) != (b.y > p.y) && p.x < e.x * w.y / e.y + a.x) { (*acc).y = -(*acc).y; }
}
fn dLeft(p: vec2f) -> f32 { var a = vec2f(1e9, -1.0); for (var i = 0; i < 13; i++) { edge(p, LEFT[i], LEFT[(i + 12) % 13], &a); } return a.y * sqrt(a.x); }
fn dButt(p: vec2f) -> f32 { var a = vec2f(1e9, -1.0); for (var i = 0; i < 10; i++) { edge(p, BUTT[i], BUTT[(i + 9) % 10], &a); } return a.y * sqrt(a.x); }
fn dBack(p: vec2f) -> f32 { var a = vec2f(1e9, -1.0); for (var i = 0; i < 8; i++) { edge(p, BACK[i], BACK[(i + 7) % 8], &a); } return a.y * sqrt(a.x); }
fn smax(a: f32, b: f32, k: f32) -> f32 { let h = max(k - abs(a - b), 0.0) / k; return max(a, b) + h * h * k * 0.25; }

fn height(p0: vec2f) -> f32 {
  let q = vec3f(p0 * 4.5, 3.7); let p = p0 + 0.035 * vec2f(noise(q), noise(q + vec3f(31, 7, 0)));
  let dl = dLeft(p); let db = dButt(p); let dk = dBack(p);
  var bed = 0.06 + 0.13 * step2(-0.7, 0.0, max(max(dl, db), dk));
  bed += 0.34 * step2(1.0, 1.75, p.y + (0.9 - p.x) * 0.35) * step2(1.3, 1.0, p.x) + 0.03 * noise(vec3f(p * 6.0, 1.0));
  let zl = 0.525 + 0.03 * step2(0.75, 0.35, p.y) + 0.22 * step2(0.0, 0.75, dl) + 0.05 * noise(vec3f(p.x * 3.0, p.y * 5.0, 9.0));
  let zb = 0.50 + 0.20 * step2(0.0, 0.55, db) + 0.05 * step2(1.0, 2.2, p.y);
  let zk = 0.450 + 0.05 * step2(0.05, 0.12, dk) + 0.12 * step2(0.2, 0.75, dk) + 0.03 * noise(vec3f(p * 5.0, 4.0));
  let hl = mix(bed, zl, step2(-0.085, 0.085 * 0.55, dl)); let hb = mix(bed, zb, step2(-0.060, 0.033, db)); let hk = mix(bed, zk, step2(-0.055, 0.03, dk));
  return smax(smax(hl, hb, 0.03), hk, 0.03);
}
fn rough_mask(p: vec3f) -> f32 { return step2(-0.12, 0.16, fbm(p * vec3f(3.2, 4.6, 6.0) + vec3f(7, 1, 3), 4)); }
fn strata(q: vec3f, thick: f32, amp: f32, seed: i32) -> f32 {
  let s = dot(q, vec3f(0.27, -0.33, 0.905)) / thick + 0.9 * noise(q * 3.5 + f32(seed)); let n = floor(s); let f = s - n;
  let a = f32(hash3(i32(n), seed, 5) >> 8u) / 16777216.0 - 0.5; let b = f32(hash3(i32(n) + 1, seed, 5) >> 8u) / 16777216.0 - 0.5;
  return amp * mix(a, b, step2(0.80, 1.0, f)) - amp * 0.35 * step2(0.12, 0.0, min(f, 1.0 - f));
}
fn warp(p: vec3f) -> vec3f { return p + vec3f(noise(p * 9.0), noise(p * 9.0 + 40.0), noise(p * 9.0 + 80.0)) * 0.018; }

/// Macro shape plus displacement the baked volume can resolve.
fn field_coarse(p: vec3f) -> f32 {
  let e = 0.004; let h = height(p.xy); let g2 = vec2f(height(p.xy + vec2f(e, 0)) - h, height(p.xy + vec2f(0, e)) - h) / e;
  var g = (p.z - h) / sqrt(1.0 + dot(g2, g2));
  var c = p - vec3f(0.80, 0.80, 0.530); c = vec3f(c.x * 0.96 + c.y * 0.28, c.y * 0.96 - c.x * 0.28, c.z + c.x * 0.12);
  g = min(g, (length(c / vec3f(0.085, 0.050, 0.011)) - 1.0) * 0.011);
  if (abs(g) > 0.09) { return g - 0.045 * sign(g); }
  let q = warp(p);
  return g - 0.050 * fbm(p * 5.0, 3) - strata(q, 0.034, 0.022, 3) - 0.014 * (ridged(q * vec3f(14, 17, 26), 3) - 0.35);
}
/// Detail below the volume's voxel size, evaluated where a ray lands.
fn detail(p: vec3f, m: f32) -> f32 {
  let q = warp(p);
  var d = strata(q, 0.0105, 0.0075, 11) * (1.0 - 0.4 * m) + strata(q, 0.0042, 0.0022, 19) * (1.0 - m);
  d += mix(0.0034, 0.0110, m) * (ridged(q * vec3f(58, 66, 90), 3) - 0.32);
  d += mix(0.0022, 0.0042, m) * (ridged(p * vec3f(170, 190, 240), 2) - 0.3) + 0.0018 * fbm(p * 110.0, 3);
  let c = abs(noise(q * vec3f(3.5, 6.0, 21.0) + 11.0)); let gate = step2(-0.05, 0.25, noise(p * 13.0 + 4.0));
  return d - 0.009 * gate * step2(0.030, 0.0, c);
}
