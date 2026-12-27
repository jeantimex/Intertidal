// Queries on the baked rock: distance, normal, shadow, occlusion and a cheap look for reflections.
@group(1) @binding(2) var rockTex: texture_3d<f32>;
fn rock_sd(p: vec3f) -> f32 { return textureSampleLevel(rockTex, lin, (p - ROCK_ORG) / ROCK_SIZE, 0.0).r; }
/// The same with cubic instead of linear blending, which has no creases at voxel borders. For shading: they would show as fine lines.
fn rock_smooth(p: vec3f) -> f32 {
  let n = vec3f(textureDimensions(rockTex)); let x = (p - ROCK_ORG) / ROCK_SIZE * n - 0.5; let i = floor(x); let f = x - i; let f2 = f * f; let f3 = f2 * f; let u = 1.0 - f;
  let w0 = u * u * u / 6.0; let w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0; let w3 = f3 / 6.0; let g0 = w0 + w1; let g1 = 1.0 - g0; let a = (i - 0.5 + w1 / g0) / n; let b = (i + 1.5 + w3 / g1) / n;
  var s = 0.0; for (var k = 0u; k < 8u; k++) { let h = vec3<bool>((k & 1u) != 0u, (k & 2u) != 0u, (k & 4u) != 0u); let w = select(g0, g1, h); s += w.x * w.y * w.z * textureSampleLevel(rockTex, lin, select(a, b, h), 0.0).r; }
  return s;
}
fn rock_n(p: vec3f, h: f32) -> vec3f { let e = vec2f(1, -1); return normalize(e.xyy * rock_sd(p + e.xyy * h) + e.yyx * rock_sd(p + e.yyx * h) + e.yxy * rock_sd(p + e.yxy * h) + e.xxx * rock_sd(p + e.xxx * h)); }
/// Coarse rock hit for secondary rays; t1 when nothing is hit.
fn rock_far_t(o: vec3f, d: vec3f, t0: f32, t1: f32) -> f32 {
  let b = box(o, safe_inv(d), ROCK_ORG + 0.004, ROCK_ORG + ROCK_SIZE - 0.004); var t = max(t0, b.x); let e = min(t1, b.y);
  for (var i = 0; i < 56 && t < e; i++) { let s = rock_sd(o + d * t); if (s < 0.0004) { return t; } t += max(s * 0.8, 0.0025); }
  return t1;
}
fn sun_rock(p: vec3f) -> f32 {
  var t = 0.008; var s = 1.0;
  for (var i = 0; i < 40 && t < 1.0; i++) { let q = p + V.sunDir * t; if (q.z > 0.95) { break; } let d = rock_sd(q); s = min(s, d * 26.0 / t); if (s < 0.01) { return 0.0; } t += clamp(d * 0.8, 0.004, 0.06); }
  return clamp(s, 0.0, 1.0);
}
fn rock_ao(p: vec3f, n: vec3f) -> f32 { var o = 0.0; var w = 1.0; for (var i = 1; i < 6; i++) { let h = 0.012 * f32(i * i) * 0.45; o += w * max(h - rock_sd(p + n * h), 0.0) / h; w *= 0.75; } return clamp(1.0 - 0.33 * o, 0.0, 1.0); }
fn rock_albedo(p: vec3f, m: f32) -> vec3f {
  let a = fbm(p * 11.0 + 2.0, 3); let g = fbm(p * 60.0, 2);
  let slab = mix(vec3f(0.050, 0.056, 0.072), vec3f(0.096, 0.103, 0.122), step2(-0.3, 0.4, a + 0.5 * g)); let crust = mix(vec3f(0.020, 0.021, 0.023), vec3f(0.052, 0.050, 0.043), step2(-0.1, 0.5, g + 0.4 * a));
  return mix(mix(slab, crust, m), vec3f(0.095, 0.068, 0.045), 0.35 * step2(0.25, 0.5, fbm(p * 7.0 + 30.0, 2)));
}
/// Cheap radiance of rock seen by reflected or refracted rays.
fn rock_far(p: vec3f) -> vec3f { let n = rock_n(p, 0.006); let m = step2(-0.12, 0.16, fbm(p * vec3f(3.2, 4.6, 6.0) + vec3f(7, 1, 3), 3)); let c = rock_albedo(p, m) * (0.75 + 0.35 * noise(p * 95.0)); return c * 0.75 * (ambient(n) * 0.55 + V.sun * (max(dot(n, V.sunDir), 0.0) * 0.25)); }
