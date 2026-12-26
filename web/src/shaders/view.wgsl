// Camera, sky, rock and water tracing shared by all render passes.
struct View { eye: vec3f, time: f32, fwd: vec3f, mode: f32, right: vec3f, px: f32, up: vec3f, samples: f32, res: vec2f, jitter: vec2f, foamR: f32, dropR: f32, split: f32, slope: f32,
  prevEye: vec3f, history: f32, prevFwd: vec3f, p0: f32, prevRight: vec3f, p1: f32, prevUp: vec3f, p2: f32 } // last rock camera; history: samples the kept image is worth
@group(1) @binding(0) var<uniform> V: View;
@group(1) @binding(1) var lin: sampler;
@group(1) @binding(2) var rockTex: texture_3d<f32>;
const ROCK_ORG = vec3f(-0.92, -0.30, 0.0);
const ROCK_SIZE = vec3f(3.84, 3.60, 0.96);
const SUN_DIR = vec3f(-0.27229, 0.56273, 0.78055);
const SUN = vec3f(4.95, 4.75, 4.4);
const SIG = vec3f(17.0, 7.0, 6.2);

/// View mode at a pixel: left of the split is always Beauty, right of it the chosen mode.
fn mode_at(p: vec2f) -> f32 { return select(V.mode, 0.0, p.x < V.split + (0.5 * V.res.y - p.y) * V.slope); }
fn ray(xy: vec2f) -> vec3f { let q = (xy - V.res * 0.5) * V.px; return normalize(V.fwd + V.right * q.x - V.up * q.y); }
/// Pixel position and view depth.
fn project(p: vec3f) -> vec3f { let d = p - V.eye; let z = dot(d, V.fwd); return vec3f(vec2f(dot(d, V.right), -dot(d, V.up)) / (z * V.px) + V.res * 0.5, z); }
fn sky(d: vec3f) -> vec3f {
  let z = max(d.z, 0.0); let base = mix(vec3f(0.42, 0.52, 0.62), vec3f(0.13, 0.22, 0.36), step2(0.0, 0.7, z));
  let c = step2(-0.12, 0.38, fbm(vec3f(d.xy / (z + 0.25), 0.0) * 1.3 + 4.0, 3)); let s = max(dot(d, SUN_DIR), 0.0);
  let l = mix(base, vec3f(0.86, 0.90, 0.95), 0.75 * c) + vec3f(1.0, 0.92, 0.8) * (0.5 * pow(s, 24.0)); return l * select(1.0, max(1.0 + d.z * 3.0, 0.12), d.z < 0.0);
}
fn ambient(n: vec3f) -> vec3f { return mix(vec3f(0.10, 0.12, 0.13), vec3f(0.44, 0.51, 0.60), 0.5 + 0.5 * n.z); }
fn ggx(n: vec3f, v: vec3f, l: vec3f, a: f32) -> f32 {
  let h = normalize(v + l); let nh = max(dot(n, h), 0.0); let nl = max(dot(n, l), 0.0); let nv = max(dot(n, v), 0.02); let a2 = a * a; let d = nh * nh * (a2 - 1.0) + 1.0; let k = a * 0.5;
  return a2 / (3.1416 * d * d) * nl / (4.0 * (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
}
fn schlick(c: f32, f0: f32) -> f32 { let x = 1.0 - clamp(c, 0.0, 1.0); let y = x * x; return f0 + (1.0 - f0) * y * y * x; }
fn box(o: vec3f, inv: vec3f, lo: vec3f, hi: vec3f) -> vec2f { let a = (lo - o) * inv; let b = (hi - o) * inv; let mn = min(a, b); let mx = max(a, b); return vec2f(max(mn.x, max(mn.y, mn.z)), min(mx.x, min(mx.y, mx.z))); }
fn safe_inv(d: vec3f) -> vec3f { return 1.0 / select(d, vec3f(1e-6), abs(d) < vec3f(1e-6)); }

fn rock_sd(p: vec3f) -> f32 { return textureSampleLevel(rockTex, lin, (p - ROCK_ORG) / ROCK_SIZE, 0.0).r; }
fn rock_n(p: vec3f, h: f32) -> vec3f { let e = vec2f(1, -1); return normalize(e.xyy * rock_sd(p + e.xyy * h) + e.yyx * rock_sd(p + e.yyx * h) + e.yxy * rock_sd(p + e.yxy * h) + e.xxx * rock_sd(p + e.xxx * h)); }
/// Coarse rock hit for secondary rays; t1 when nothing is hit.
fn rock_far_t(o: vec3f, d: vec3f, t0: f32, t1: f32) -> f32 {
  let b = box(o, safe_inv(d), ROCK_ORG + 0.004, ROCK_ORG + ROCK_SIZE - 0.004); var t = max(t0, b.x); let e = min(t1, b.y);
  for (var i = 0; i < 56 && t < e; i++) { let s = rock_sd(o + d * t); if (s < 0.0004) { return t; } t += max(s * 0.8, 0.0025); }
  return t1;
}
fn sun_rock(p: vec3f) -> f32 {
  var t = 0.008; var s = 1.0;
  for (var i = 0; i < 40 && t < 1.0; i++) { let q = p + SUN_DIR * t; if (q.z > 0.95) { break; } let d = rock_sd(q); s = min(s, d * 26.0 / t); if (s < 0.01) { return 0.0; } t += clamp(d * 0.8, 0.004, 0.06); }
  return clamp(s, 0.0, 1.0);
}
fn rock_ao(p: vec3f, n: vec3f) -> f32 { var o = 0.0; var w = 1.0; for (var i = 1; i < 6; i++) { let h = 0.012 * f32(i * i) * 0.45; o += w * max(h - rock_sd(p + n * h), 0.0) / h; w *= 0.75; } return clamp(1.0 - 0.33 * o, 0.0, 1.0); }
fn rock_albedo(p: vec3f, m: f32) -> vec3f {
  let a = fbm(p * 11.0 + 2.0, 3); let g = fbm(p * 60.0, 2);
  let slab = mix(vec3f(0.050, 0.056, 0.072), vec3f(0.096, 0.103, 0.122), step2(-0.3, 0.4, a + 0.5 * g)); let crust = mix(vec3f(0.020, 0.021, 0.023), vec3f(0.052, 0.050, 0.043), step2(-0.1, 0.5, g + 0.4 * a));
  return mix(mix(slab, crust, m), vec3f(0.095, 0.068, 0.045), 0.35 * step2(0.25, 0.5, fbm(p * 7.0 + 30.0, 2)));
}
/// Cheap radiance of rock seen by reflected or refracted rays.
fn rock_far(p: vec3f) -> vec3f { let n = rock_n(p, 0.006); let m = step2(-0.12, 0.16, fbm(p * vec3f(3.2, 4.6, 6.0) + vec3f(7, 1, 3), 3)); let c = rock_albedo(p, m) * (0.75 + 0.35 * noise(p * 95.0)); return c * 0.75 * (ambient(n) * 0.55 + SUN * (max(dot(n, SUN_DIR), 0.0) * 0.25)); }
/// Slope of the fine ripples the solver cannot resolve. Each octave is a scatter of short wave packets with random
/// heading, length and phase; summing endless plane waves instead makes their crests interlock into a visible weave.
fn ripples(p: vec2f, t: f32) -> vec2f {
  let gust = 0.22 + 0.95 * step2(-0.30, 0.50, noise(vec3f(p * 5.0 + vec2f(-0.5, 0.7) * t, 3.0))); var s = vec2f(0); var lam = 0.0040; var amp = 0.21;
  for (var o = 0; o < 7; o++) {
    let fade = step2(0.35, 0.15, V.px * 1.3 / lam);
    if (fade > 0.0) {
      // Packets are kept short: longer ones hold several parallel crests and read as fingerprints.
      let k0 = 6.2832 / lam; let cell = lam * 1.5; let w0 = sqrt(9.81 * k0 + 7.3e-5 * k0 * k0 * k0); let group = 0.5 * (9.81 + 2.19e-4 * k0 * k0) / w0;
      let a = f32(o) * 2.4; let rot = mat2x2f(cos(a), sin(a), -sin(a), cos(a)); // no two octaves share cell axes
      let q = rot * (p - vec2f(-0.18, 0.98) * group * t) / cell; let c = floor(q); let f = q - c;
      for (var i = 0; i < 9; i++) {
        let g = vec2f(f32(i % 3), f32(i / 3)) - 1.0; let h = hash3(i32(c.x + g.x), i32(c.y + g.y), o); let h2 = hash3(bitcast<i32>(h), o, 7);
        let r = vec4f(vec4u(h & 255u, (h >> 8u) & 255u, (h >> 16u) & 255u, h >> 24u)) / 255.0; let d = (f - g - r.xy) * cell; let e = 1.0 - dot(d, d) / (cell * cell); if (e <= 0.0) { continue; }
        let spread = r.z + f32(h2 & 255u) / 255.0 - 1.0; let b = 1.75 + 2.1 * spread; let dir = vec2f(cos(b), sin(b)); let k = k0 * (0.6 + 0.9 * r.w);
        let along = dot(d * rot, dir); // d is in the rotated cell frame
        let w = sqrt(9.81 * k + 7.3e-5 * k * k * k) - k * group * dot(dir, vec2f(-0.18, 0.98)); // phase speed relative to the drifting packet
        s += dir * (amp * fade * e * e * e * cos(along * k - w * t + f32(h2 >> 8u) * 3.7451e-7));
      }
    }
    lam *= 1.55; amp *= 0.80; // the solver already carries the longer waves
  }
  return s * gust;
}
