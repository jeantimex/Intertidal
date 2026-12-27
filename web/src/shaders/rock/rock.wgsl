// Rock is static, so earlier samples stay useful: jittered ones add up while the camera rests, and are looked up at their
// previous screen position while it moves. Without that, pixel-sized wet glints flicker. Dry, wet and clay looks are separate.
// Shading is by far the dearest part, so the picture is split into tiles and each frame shades one in eight.
@group(0) @binding(0) var pDry: texture_2d<f32>;
@group(0) @binding(1) var pWet: texture_2d<f32>;
@group(0) @binding(2) var pMisc: texture_2d<f32>;
@group(0) @binding(3) var pT: texture_2d<f32>;
@group(0) @binding(4) var pN: texture_2d<f32>; // water normals of the previous frame, w = 1 where water covers the rock
struct Out { @location(0) dry: vec4f, @location(1) wet: vec4f, @location(2) misc: vec4f, @location(3) t: vec4f }
fn full(p: vec3f, m: f32) -> f32 { return rock_sd(p) - detail(p, m); }
fn full_smooth(p: vec3f, m: f32) -> f32 { return rock_smooth(p) - detail(p, m); }
/// Catmull-Rom lookup; plain bilinear would blur a little more on every moving frame.
fn sharp(tex: texture_2d<f32>, xy: vec2f) -> vec4f {
  let c = floor(xy - 0.5) + 0.5; let f = xy - c; let w0 = f * (-0.5 + f * (1.0 - 0.5 * f)); let w1 = 1.0 + f * f * (-2.5 + 1.5 * f); let w2 = f * (0.5 + f * (2.0 - 1.5 * f)); let w3 = f * f * (-0.5 + 0.5 * f);
  let w = w1 + w2; let a = (c - 1.0) / V.res; let m = (c + w2 / w) / V.res; let z = (c + 2.0) / V.res;
  let s = textureSampleLevel(tex, lin, m, 0.0) * w.x * w.y + textureSampleLevel(tex, lin, vec2f(a.x, m.y), 0.0) * w0.x * w.y + textureSampleLevel(tex, lin, vec2f(z.x, m.y), 0.0) * w3.x * w.y
    + textureSampleLevel(tex, lin, vec2f(m.x, a.y), 0.0) * w.x * w0.y + textureSampleLevel(tex, lin, vec2f(m.x, z.y), 0.0) * w.x * w3.y;
  return s / (w.x * w.y + (w0.x + w3.x) * w.y + w.x * (w0.y + w3.y));
}
/// Whether this pixel's tile is shaded in this frame; neighbouring tiles take turns.
fn my_turn(ip: vec2i) -> bool { let q = vec2u(ip) / 16u; let turn = (q.x & 1u) + 2u * ((q.x + q.y) & 1u) + 4u * (((q.x >> 1u) + (q.y >> 1u)) & 1u); return turn == u32(V.phase); }
/// Where the ray from here through d meets the surface seen in the previous picture; 0 when that picture does not show it.
fn carried_t(ip: vec2i, d: vec3f) -> f32 {
  var t = textureLoad(pT, ip, 0).r; if (t > 1e3) { return 0.0; }
  for (var i = 0; i < 6; i++) {
    let e = V.eye + d * t - V.prevEye; let z = dot(e, V.prevFwd); if (z < 0.05) { return 0.0; } let xy = vec2f(dot(e, V.prevRight), -dot(e, V.prevUp)) / (z * V.px) + V.res * 0.5 - 0.5;
    if (any(xy < vec2f(1)) || any(xy > V.res - 3.0)) { return 0.0; } let c = vec2i(xy); let f = fract(xy);
    let q = vec4f(textureLoad(pT, c, 0).r, textureLoad(pT, c + vec2i(1, 0), 0).r, textureLoad(pT, c + vec2i(0, 1), 0).r, textureLoad(pT, c + 1, 0).r); let lo = min(min(q.x, q.y), min(q.z, q.w)); let hi = max(max(q.x, q.y), max(q.z, q.w));
    var s = mix(mix(q.x, q.y, f.x), mix(q.z, q.w, f.x), f.y); var at = xy;
    if (hi - lo > 0.015 * lo) { // an edge: do not mix the two sides, take the nearest sample as it is
      let o = select(vec2i(0), vec2i(1), f > vec2f(0.5)); s = q[o.x + 2 * o.y]; if (s > 1e3) { return 0.0; } at = vec2f(c + o);
    }
    let r = (at + 0.5 - V.res * 0.5) * V.px; let hit = V.prevEye + normalize(V.prevFwd + V.prevRight * r.x - V.prevUp * r.y) * s;
    let n = dot(hit - V.eye, d); let miss = length(hit - V.eye - d * n); t = n; if (miss < 0.75 * V.px * n) { return t; }
  }
  return 0.0;
}
/// Whether no nearer rock has moved in front of a carried distance. Without this, water shows through the rock after a turn, and stays.
fn in_sight(d: vec3f, t0: f32, t1: f32) -> bool {
  var s = t0; let e = t1 - 0.02; for (var i = 0; i < 48; i++) { if (s >= e) { return true; } let c = rock_sd(V.eye + d * s); if (c < -0.002) { return false; } s += max(c, 0.004); }
  return false; // not settled: trace it properly
}
@fragment fn main(@builtin(position) fc: vec4f) -> Out {
  let ip = vec2i(fc.xy); let d = ray(fc.xy + V.jitter); var out: Out; let k = V.samples; let mine = my_turn(ip) && (k > 0.0 || textureLoad(pN, ip, 0).w < 0.5); // under water the kept picture will do
  if (k > 0.0 && !mine) { return Out(textureLoad(pDry, ip, 0), textureLoad(pWet, ip, 0), textureLoad(pMisc, ip, 0), textureLoad(pT, ip, 0)); }
  var t = 1e4; var m = 0.0; let b = box(V.eye, safe_inv(d), ROCK_ORG + 0.004, ROCK_ORG + ROCK_SIZE - 0.004);
  if (k == 0.0 && !mine && V.history > 0.0) { let c = carried_t(ip, d); if (c > 0.0 && in_sight(d, max(b.x, 0.05), c)) { t = c; } }
  if (t > 1e3 && b.y > max(b.x, 0.0)) {
    var s = max(b.x, 0.05); var have = false; var i = 0;
    for (; i < 190 && s < b.y; i++) {
      let p = V.eye + d * s; let c = rock_sd(p);
      if (c > 0.015) { s += (c - 0.012) * 0.75; continue; }
      if (!have) { m = rough_mask(p); have = true; }
      let f = c - detail(p, m); if (f < 0.35 * V.px * s) { t = s; break; } s += max(f * 0.5, 0.0004);
    }
    if (i == 190) { t = s; } // grazing a ledge: close enough
  }
  // Look this point up in the previous picture.
  var kept = false; var was: Out;
  if (k == 0.0 && V.history > 0.0 && t < 1e3) {
    let e = V.eye + d * t - V.prevEye; let z = dot(e, V.prevFwd); let xy = vec2f(dot(e, V.prevRight), -dot(e, V.prevUp)) / (z * V.px) + V.res * 0.5;
    if (z > 0.05 && all(xy > vec2f(1)) && all(xy < V.res - 1.0)) {
      let dist = length(e);
      if (abs(textureLoad(pT, vec2i(xy), 0).r - dist) < 0.025 * dist) { // same surface, not something it was hidden behind
        kept = true; was = Out(max(sharp(pDry, xy), vec4f(0)), sharp(pWet, xy), textureSampleLevel(pMisc, lin, xy / V.res, 0.0), vec4f(t, 0, 0, 1)); was.wet = vec4f(max(was.wet.rgb, vec3f(0)), was.wet.a);
        if (!mine) { return was; }
      }
    }
  }
  var dry = vec3f(0); var wet = vec3f(0); var off = 0.0; var clay = 0.13; var ao = 1.0;
  if (t < 1e3) {
    let p = V.eye + d * t; let h = max(0.0006, V.px * t * 0.8); let e = vec2f(1, -1); m = rough_mask(p);
    let n = normalize(e.xyy * full_smooth(p + e.xyy * h, m) + e.yyx * full_smooth(p + e.yyx * h, m) + e.yxy * full_smooth(p + e.yxy * h, m) + e.xxx * full_smooth(p + e.xxx * h, m)); let nc = rock_n(p, 0.007);
    let g = max(V.px * t, 0.0003); let c0 = 0.6 * noise(p * 700.0) + 0.55 * noise(p * 1500.0); let gr = vec3f(0.6 * noise((p + vec3f(g, 0, 0)) * 700.0) + 0.55 * noise((p + vec3f(g, 0, 0)) * 1500.0), 0.6 * noise((p + vec3f(0, g, 0)) * 700.0) + 0.55 * noise((p + vec3f(0, g, 0)) * 1500.0), 0.6 * noise((p + vec3f(0, 0, g)) * 700.0) + 0.55 * noise((p + vec3f(0, 0, g)) * 1500.0)) - c0;
    let fine = normalize(n - (gr - n * dot(gr, n)) * (0.0009 / g) * mix(0.6, 0.85, m)); let v = -d;
    let cav = clamp(0.80 + 55.0 * detail(p, m), 0.25, 1.0); ao = rock_ao(p + nc * 0.004, nc) * cav; var sh = sun_rock(p + nc * 0.010); var near = 1.0;
    for (var i = 1; i < 11; i++) { let s = 0.0003 * f32(i * i) + 0.0012; near = min(near, 0.55 + 9.0 * full(p + n * 0.0012 + V.sunDir * s, m) / s); } sh *= clamp(near, 0.0, 1.0); // fine relief shadows itself
    var occ = 0.0; for (var i = 1; i < 5; i++) { let s = 0.0035 * f32(i * i) * 0.5 + 0.001; occ += max(s - full(p + n * s, m), 0.0) / s; } ao *= clamp(1.12 - 0.36 * occ, 0.12, 1.0);
    let alb = rock_albedo(p, m) * (1.0 + 0.3 * noise(p * 800.0)); let lit = ambient(fine) * ao + V.sun * (max(dot(fine, V.sunDir), 0.0) * sh);
    dry = alb * 0.52 * lit + V.sun * (sh * ggx(fine, v, V.sunDir, 0.55) * 0.035);
    let nw = normalize(n * 0.2 + fine * 0.8); let r = reflect(d, nw); wet = alb * 0.22 * lit + sky(r) * (schlick(dot(nw, v), 0.022) * ao * step2(-0.25, 0.35, dot(r, n)) * 0.6);
    let cs = p * 430.0 + vec3f(noise(p * 300.0), noise(p * 300.0 + 9.0), noise(p * 300.0 + 19.0)) * 0.9; let ci = vec3i(floor(cs)); let hh = hash3(ci.x, ci.y, ci.z); let u = vec3f(vec3u(hh & 1023u, (hh >> 10u) & 1023u, (hh >> 20u) & 1023u)) / 511.5 - 1.0;
    let nf = normalize(n * 0.8 + fine * 0.2 + u * 0.45); let fr = schlick(dot(normalize(v + V.sunDir), v), 0.025);
    wet += min(V.sun * (max(sh, 0.55) * step2(-0.25, 0.35, noise(p * 21.0)) * (ggx(nf, v, V.sunDir, 0.05) * 0.9 + ggx(nw, v, V.sunDir, 0.25) * 0.14) * fr), vec3f(9));
    off = 0.22 * noise(p * 38.0) + 0.10 * noise(p * 120.0);
    let cn = normalize(n * 0.7 + fine * 0.3); clay = mix(0.165, 0.085, m) * ao * (0.50 + 0.22 * cn.z + 0.62 * max(dot(cn, normalize(vec3f(-0.55, -0.25, 0.80))), 0.0));
  } else { dry = backdrop(d); wet = dry; }
  out.dry = vec4f(dry, 1); out.wet = vec4f(wet, off); out.misc = vec4f(clay, ao, select(0.0, 1.0, t < 1e3), 1); out.t = vec4f(t, 0, 0, 1);
  if (kept) { let w = 0.5; out.dry = mix(was.dry, out.dry, w); out.wet = mix(was.wet, vec4f(min(out.wet.rgb, vec3f(3)), out.wet.a), w); out.misc = mix(was.misc, out.misc, w); }
  let old = textureLoad(pT, ip, 0).r; if (k == 1.0 && abs(old - t) > 0.02 * min(old, t)) { return out; } // the view has just come to rest: correct what was carried wrongly
  if (k > 0.0) { let w = 1.0 / (k + 1.0 + V.history); out.dry = mix(textureLoad(pDry, ip, 0), out.dry, w); out.wet = mix(textureLoad(pWet, ip, 0), out.wet, w); out.misc = mix(textureLoad(pMisc, ip, 0), out.misc, w); out.t = textureLoad(pT, ip, 0); }
  return out;
}
