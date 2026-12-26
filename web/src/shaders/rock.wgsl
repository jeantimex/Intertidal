// Rock is static: accumulate jittered samples while the camera rests, storing dry, wet and clay looks separately.
@group(0) @binding(0) var pDry: texture_2d<f32>;
@group(0) @binding(1) var pWet: texture_2d<f32>;
@group(0) @binding(2) var pMisc: texture_2d<f32>;
@group(0) @binding(3) var pT: texture_2d<f32>;
struct Out { @location(0) dry: vec4f, @location(1) wet: vec4f, @location(2) misc: vec4f, @location(3) t: vec4f }
fn full(p: vec3f, m: f32) -> f32 { return rock_sd(p) - detail(p, m); }
@fragment fn main(@builtin(position) fc: vec4f) -> Out {
  let ip = vec2i(fc.xy); let d = ray(fc.xy + V.jitter); var out: Out; let k = V.samples;
  var t = 1e4; var m = 0.0; let b = box(V.eye, safe_inv(d), ROCK_ORG + 0.004, ROCK_ORG + ROCK_SIZE - 0.004);
  if (b.y > max(b.x, 0.0)) {
    var s = max(b.x, 0.05); var have = false; var i = 0;
    for (; i < 190 && s < b.y; i++) {
      let p = V.eye + d * s; let c = rock_sd(p);
      if (c > 0.015) { s += (c - 0.012) * 0.75; continue; }
      if (!have) { m = rough_mask(p); have = true; }
      let f = c - detail(p, m); if (f < 0.35 * V.px * s) { t = s; break; } s += max(f * 0.5, 0.0004);
    }
    if (i == 190) { t = s; } // grazing a ledge: close enough
  }
  var dry = vec3f(0); var wet = vec3f(0); var off = 0.0; var clay = 0.13; var ao = 1.0;
  if (t < 1e3) {
    let p = V.eye + d * t; let h = max(0.0006, V.px * t * 0.8); let e = vec2f(1, -1); m = rough_mask(p);
    let n = normalize(e.xyy * full(p + e.xyy * h, m) + e.yyx * full(p + e.yyx * h, m) + e.yxy * full(p + e.yxy * h, m) + e.xxx * full(p + e.xxx * h, m)); let nc = rock_n(p, 0.007);
    let g = max(V.px * t, 0.0003); let c0 = 0.6 * noise(p * 700.0) + 0.55 * noise(p * 1500.0); let gr = vec3f(0.6 * noise((p + vec3f(g, 0, 0)) * 700.0) + 0.55 * noise((p + vec3f(g, 0, 0)) * 1500.0), 0.6 * noise((p + vec3f(0, g, 0)) * 700.0) + 0.55 * noise((p + vec3f(0, g, 0)) * 1500.0), 0.6 * noise((p + vec3f(0, 0, g)) * 700.0) + 0.55 * noise((p + vec3f(0, 0, g)) * 1500.0)) - c0;
    let fine = normalize(n - (gr - n * dot(gr, n)) * (0.0009 / g) * mix(0.6, 0.85, m)); let v = -d;
    let cav = clamp(0.80 + 55.0 * detail(p, m), 0.25, 1.0); ao = rock_ao(p + nc * 0.004, nc) * cav; var sh = sun_rock(p + nc * 0.010); var near = 1.0;
    for (var i = 1; i < 11; i++) { let s = 0.0003 * f32(i * i) + 0.0012; near = min(near, 0.55 + 9.0 * full(p + n * 0.0012 + SUN_DIR * s, m) / s); } sh *= clamp(near, 0.0, 1.0); // fine relief shadows itself
    var occ = 0.0; for (var i = 1; i < 5; i++) { let s = 0.0035 * f32(i * i) * 0.5 + 0.001; occ += max(s - full(p + n * s, m), 0.0) / s; } ao *= clamp(1.12 - 0.36 * occ, 0.12, 1.0);
    let alb = rock_albedo(p, m) * (1.0 + 0.3 * noise(p * 800.0)); let lit = ambient(fine) * ao + SUN * (max(dot(fine, SUN_DIR), 0.0) * sh);
    dry = alb * 0.52 * lit + SUN * (sh * ggx(fine, v, SUN_DIR, 0.55) * 0.035);
    let nw = normalize(n * 0.2 + fine * 0.8); let r = reflect(d, nw); wet = alb * 0.22 * lit + sky(r) * (schlick(dot(nw, v), 0.022) * ao * step2(-0.25, 0.35, dot(r, n)) * 0.6);
    let cs = p * 430.0 + vec3f(noise(p * 300.0), noise(p * 300.0 + 9.0), noise(p * 300.0 + 19.0)) * 0.9; let ci = vec3i(floor(cs)); let hh = hash3(ci.x, ci.y, ci.z); let u = vec3f(vec3u(hh & 1023u, (hh >> 10u) & 1023u, (hh >> 20u) & 1023u)) / 511.5 - 1.0;
    let nf = normalize(n * 0.8 + fine * 0.2 + u * 0.45); let fr = schlick(dot(normalize(v + SUN_DIR), v), 0.025);
    wet += min(SUN * (max(sh, 0.55) * step2(-0.25, 0.35, noise(p * 21.0)) * (ggx(nf, v, SUN_DIR, 0.05) * 0.9 + ggx(nw, v, SUN_DIR, 0.25) * 0.14) * fr), vec3f(9));
    off = 0.22 * noise(p * 38.0) + 0.10 * noise(p * 120.0);
    let cn = normalize(n * 0.7 + fine * 0.3); clay = mix(0.165, 0.085, m) * ao * (0.50 + 0.22 * cn.z + 0.62 * max(dot(cn, normalize(vec3f(-0.55, -0.25, 0.80))), 0.0));
  } else { dry = mix(vec3f(0.10, 0.19, 0.27), vec3f(0.22, 0.32, 0.40), step2(-0.3, 0.3, noise(d * 60.0))); if (d.z > 0.0) { dry = sky(d); } wet = dry; }
  out.dry = vec4f(dry, 1); out.wet = vec4f(wet, off); out.misc = vec4f(clay, ao, select(0.0, 1.0, t < 1e3), 1); out.t = vec4f(t, 0, 0, 1);
  if (k > 0.0) { let w = 1.0 / (k + 1.0); out.dry = mix(textureLoad(pDry, ip, 0), out.dry, w); out.wet = mix(textureLoad(pWet, ip, 0), out.wet, w); out.misc = mix(textureLoad(pMisc, ip, 0), out.misc, w); out.t = textureLoad(pT, ip, 0); }
  return out;
}
