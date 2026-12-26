// Camera, light and sky, shared by all render passes.
struct View { eye: vec3f, time: f32, fwd: vec3f, mode: f32, right: vec3f, px: f32, up: vec3f, samples: f32, res: vec2f, jitter: vec2f, foamR: f32, dropR: f32, split: f32, slope: f32,
  prevEye: vec3f, history: f32, prevFwd: vec3f, phase: f32, prevRight: vec3f, p1: f32, prevUp: vec3f, p2: f32,
  scatter: vec3f, ripple: f32, absorb: vec3f, mirror: f32, foamTint: vec3f, cover: f32, tint: vec3f, milk: f32,
  sunDir: vec3f, p3: f32, sun: vec3f, p4: f32, skyLight: vec3f, p5: f32, sunIn: vec3f, p6: f32, dusk: vec3f, p7: f32 } // last rock camera; history: samples the kept image is worth; phase: which tiles to shade; last line: panel settings (settings.ts); tint: what the picked water colour adds to pale things. Then the light (settings.ts): towards the sun, its colour, light of the sky and sun in the water relative to the default, and the glow round a low sun
@group(1) @binding(0) var<uniform> V: View;
@group(1) @binding(1) var lin: sampler;

/// View mode at a pixel: left of the split is always Beauty, right of it the chosen mode.
fn mode_at(p: vec2f) -> f32 { return select(V.mode, 0.0, p.x < V.split + (0.5 * V.res.y - p.y) * V.slope); }
fn ray(xy: vec2f) -> vec3f { let q = (xy - V.res * 0.5) * V.px; return normalize(V.fwd + V.right * q.x - V.up * q.y); }
/// Pixel position and view depth.
fn project(p: vec3f) -> vec3f { let d = p - V.eye; let z = dot(d, V.fwd); return vec3f(vec2f(dot(d, V.right), -dot(d, V.up)) / (z * V.px) + V.res * 0.5, z); }
fn sky(d: vec3f) -> vec3f {
  let z = max(d.z, 0.0); let base = mix(vec3f(0.42, 0.52, 0.62), vec3f(0.13, 0.22, 0.36), step2(0.0, 0.7, z));
  let c = step2(-0.12, 0.38, fbm(vec3f(d.xy / (z + 0.25), 0.0) * 1.3 + 4.0, 3)); let s = max(dot(d, V.sunDir), 0.0);
  let l = mix(base, vec3f(0.86, 0.90, 0.95), 0.75 * c) + vec3f(1.0, 0.92, 0.8) * (0.5 * pow(s, 24.0)) * V.sunIn; return (l * V.skyLight + V.dusk * (pow(s, 5.0) * exp(-4.0 * z))) * select(1.0, max(1.0 + d.z * 3.0, 0.12), d.z < 0.0);
}
/// Haze that sky and distant sea both fade into, so the horizon has no seam.
fn haze(d: vec3f) -> vec3f { let a = 0.5 + 0.5 * dot(normalize(d.xy + 1e-5), normalize(V.sunDir.xy)); return mix(vec3f(0.52, 0.60, 0.67), vec3f(0.66, 0.70, 0.73), a) * V.skyLight + V.dusk * (a * a * a * 0.7); }
fn backdrop(d: vec3f) -> vec3f { return mix(haze(d), sky(vec3f(d.xy, max(d.z, 0.0))), step2(0.0, 0.22, d.z)); }
fn ambient(n: vec3f) -> vec3f { return V.skyLight * mix(vec3f(0.10, 0.12, 0.13), vec3f(0.44, 0.51, 0.60), 0.5 + 0.5 * n.z); }
fn ggx(n: vec3f, v: vec3f, l: vec3f, a: f32) -> f32 {
  let h = normalize(v + l); let nh = max(dot(n, h), 0.0); let nl = max(dot(n, l), 0.0); let nv = max(dot(n, v), 0.02); let a2 = a * a; let d = nh * nh * (a2 - 1.0) + 1.0; let k = a * 0.5;
  return a2 / (3.1416 * d * d) * nl / (4.0 * (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
}
fn schlick(c: f32, f0: f32) -> f32 { let x = 1.0 - clamp(c, 0.0, 1.0); let y = x * x; return f0 + (1.0 - f0) * y * y * x; }
fn box(o: vec3f, inv: vec3f, lo: vec3f, hi: vec3f) -> vec2f { let a = (lo - o) * inv; let b = (hi - o) * inv; let mn = min(a, b); let mx = max(a, b); return vec2f(max(mn.x, max(mn.y, mn.z)), min(mx.x, min(mx.y, mx.z))); }
fn safe_inv(d: vec3f) -> vec3f { return 1.0 / select(d, vec3f(1e-6), abs(d) < vec3f(1e-6)); }
