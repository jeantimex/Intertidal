// Water surface queries: density volume inside the solver box, analytic waves beyond it.
@group(1) @binding(3) var surfTex: texture_3d<f32>;
@group(1) @binding(4) var occTex: texture_3d<f32>;
const ISO = 0.36;
fn water_f(p: vec3f) -> f32 { return ISO - textureSampleLevel(surfTex, lin, p / (vec3f(P.rn) * P.vox), 0.0).r; }
/// Solver box plus the land around it. The open sea is drawn everywhere else, also behind the rocks.
fn inside_box(p: vec2f) -> bool { let far = ROCK_ORG.xy + ROCK_SIZE.xy; return p.y > 3.0 * P.dx && p.x < DOMAIN.x - 3.0 * P.dx && p.x > ROCK_ORG.x && p.y < far.y; }
/// March until sgn * f changes to <= 0. Returns t1 when it does not.
fn water_march(o: vec3f, d: vec3f, t0: f32, t1: f32, sgn: f32) -> f32 {
  let inv = safe_inv(d); let b = box(o, inv, vec3f(P.dx, 3.0 * P.dx, P.dx), DOMAIN - vec3f(3.0, 1.0, 1.0) * P.dx); var t = max(t0, b.x + 1e-4); let e = min(t1, b.y - 1e-4); let bs = 8.0 * P.vox; var last = -1.0; var lv = 0.0;
  for (var i = 0; i < 260 && t < e; i++) {
    let p = o + d * t; let c = floor(p / bs); let oc = textureLoad(occTex, vec3i(c), 0).rg;
    if ((sgn > 0.0 && oc.r < ISO) || (sgn < 0.0 && oc.g > ISO)) { let x = max((c * bs - o) * inv, ((c + 1.0) * bs - o) * inv); t = max(min(x.x, min(x.y, x.z)), t) + 1e-4; last = -1.0; continue; }
    let v = water_f(p) * sgn;
    if (v <= 0.0) {
      if (last < 0.0) { return t; } var a = last; var va = lv; var z = t; var vz = v;
      for (var k = 0; k < 4; k++) { let m = mix(a, z, clamp(va / (va - vz), 0.1, 0.9)); let vm = water_f(o + d * m) * sgn; if (vm > 0.0) { a = m; va = vm; } else { z = m; vz = vm; } }
      return mix(a, z, va / (va - vz));
    }
    last = t; lv = v; t += P.vox * clamp(v * 3.0, 0.45, 1.0);
  }
  return t1;
}
fn water_n(p: vec3f) -> vec3f {
  if (!inside_box(p.xy)) { let h = 0.004; let e = wave_eta(p.xy); return normalize(vec3f(e - wave_eta(p.xy + vec2f(h, 0)), e - wave_eta(p.xy + vec2f(0, h)), h)); }
  let e = vec2f(1, -1); var g = vec3f(0);
  for (var i = 0; i < 2; i++) { let h = P.vox * select(2.6, 1.3, i == 0); g += e.xyy * water_f(p + e.xyy * h) + e.yyx * water_f(p + e.yyx * h) + e.yxy * water_f(p + e.yxy * h) + e.xxx * water_f(p + e.xxx * h); }
  return normalize(g + vec3f(0, 0, 1e-6));
}
/// Open sea outside the solver box.
fn sea_t(o: vec3f, d: vec3f, t1: f32) -> f32 {
  if (d.z > -0.01) { return t1; } var a = max((SEA + 0.16 - o.z) / d.z, 0.0); let z = min((SEA - 0.12 - o.z) / d.z, t1); let st = (z - a) / 14.0; if (st <= 0.0) { return t1; }
  for (var i = 0; i < 15; i++) { let p = o + d * a; if (p.z < wave_eta(p.xy)) { var lo = a - st; var hi = a; for (var k = 0; k < 5; k++) { let m = 0.5 * (lo + hi); let q = o + d * m; if (q.z < wave_eta(q.xy)) { hi = m; } else { lo = m; } } return select(hi, t1, inside_box((o + d * hi).xy)); } a += st; }
  return t1;
}
