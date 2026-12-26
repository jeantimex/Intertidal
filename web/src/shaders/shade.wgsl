@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var tDry: texture_2d<f32>;
@group(0) @binding(2) var tWet: texture_2d<f32>;
@group(0) @binding(3) var tMisc: texture_2d<f32>;
@group(0) @binding(4) var tRock: texture_2d<f32>;
@group(0) @binding(5) var tN: texture_2d<f32>;
@group(0) @binding(6) var tT: texture_2d<f32>;
@group(0) @binding(7) var tFoam: texture_2d<f32>;
@group(0) @binding(8) var tWide: texture_2d<f32>;
@group(0) @binding(9) var volTex: texture_3d<f32>;
fn vol(p: vec3f) -> vec2f { return textureSampleLevel(volTex, lin, p / (vec3f(textureDimensions(volTex)) * 2.0 * P.dx), 0.0).rg; }
fn bubbles(p: vec3f) -> f32 { let b = vol(p).r * 1.1; return b / (1.0 + 0.012 * b); }
fn shade_water(x: vec3f, n0: vec3f, d: vec3f, t: f32, seed: f32) -> vec3f {
  let rp = ripples(x.xy, V.time); var n = normalize(n0 - vec3f(rp, 0) * max(n0.z, 0.0)); let nd = dot(n, d); if (nd > -0.03) { n = normalize(n - d * (nd + 0.03)); }
  let v = -d; let nv = dot(n, v); let fz = schlick(nv, 0.02);
  let r = reflect(d, n); let o1 = x + n * 0.006; let hr = rock_far_t(o1, r, 0.004, 1.2); var refl: vec3f; if (hr < 1.2) { refl = rock_far(o1 + r * hr); } else { refl = sky(r); }
  let q = refract(d, n, 0.75); let o = x - n * 0.004; var tr = rock_far_t(o, q, 0.0, 1.5); if (tr >= 1.5 && q.z < 0.0) { tr = min(o.z / -q.z, 1.5); }
  var te = 1e3; if (inside_box(x.xy)) { te = water_march(o, q, 0.010, tr, -1.0); if (te < tr && water_march(o, q, te + 0.004, min(te + 0.035, tr), 1.0) < min(te + 0.035, tr)) { te = tr; } }
  let thin = te < tr; let len = min(te, tr); let end = o + q * len; var behind = vec3f(0);
  if (thin) { // look out through the back of a crest or sheet
    let y = o + q * (te + 0.005); let h = rock_far_t(y, d, 0.0, 1.5); let h2 = water_march(y, d, 0.005, h, 1.0);
    if (h2 < h) { let p2 = y + d * h2; let nb = water_n(p2); let rb = ripples(p2.xy, V.time); let n2 = normalize(nb - vec3f(rb, 0) * max(nb.z, 0.0)); let dp = rock_far_t(p2, normalize(d * 0.75 - n2 * 0.35), 0.004, 0.5); let b2 = bubbles(p2 - n2 * 0.01);
      behind = sky(reflect(d, n2)) * schlick(-dot(n2, d), 0.02) + mix(vec3f(0.030, 0.050, 0.045), vec3f(0.008, 0.045, 0.058), step2(0.0, 0.25, dp)) + vec3f(0.16, 0.26, 0.28) * (b2 / (b2 + 40.0)) * (0.25 + 0.9 * max(dot(n2, SUN_DIR), 0.0)); }
    else if (h < 1.5) { behind = rock_far(y + d * h); } else { behind = sky(d) * 0.4; }
  } else if (tr < 1.49) { let ca = ripples(end.xy * 0.8 + vec2f(3, 1), V.time); behind = rock_far(end) * 0.85 * exp(-SIG * max(x.z - end.z, 0.0) * 0.8) * (1.0 + 3.5 * max(0.10 - abs(ca.x + ca.y), -0.1)); }
  let sunlit = mix(0.30, 1.0, sun_rock(x + n0 * 0.006)); var lum = vec3f(0); var tr3 = vec3f(1); let far = min(len, 0.45);
  for (var i = 0; i < 6; i++) {
    let a = (f32(i) + seed) / 6.0; let p = o + q * (far * a * a); let ds = far * (2.0 * a + 0.05) / 6.0; let b = bubbles(p); let li = exp(-SIG * max(x.z - p.z, 0.0) * 0.9) * (0.42 + 0.95 * sunlit); let ext = SIG + b; let at = exp(-ext * ds);
    lum += tr3 * (vec3f(0.030, 0.310, 0.335) * 0.55 + vec3f(0.62, 0.90, 0.95) * (b * 0.24)) * li / ext * (1.0 - at); tr3 *= at;
  }
  tr3 *= exp(-SIG * max(len - far, 0.0));
  return refl * fz + (lum + behind * tr3) * (1.0 - fz) + min(SUN * (sunlit * 0.62 * ggx(n, v, SUN_DIR, 0.020 + 9.0 * V.px * t) * schlick(dot(normalize(v + SUN_DIR), v), 0.02) * 0.23), vec3f(8));
}
fn hgt(ip: vec2i) -> f32 { let q = clamp(ip, vec2i(0), vec2i(V.res) - 1); let uv = (vec2f(q) + 0.5) / V.res; return 0.0013 * (1.0 - exp(-textureLoad(tFoam, q, 0).r * 0.55)) + 0.0075 * (1.0 - exp(-textureSampleLevel(tWide, lin, uv, 0.0).r * 0.30)); }
@fragment fn main(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let ip = vec2i(fc.xy); let d = ray(fc.xy); let nn = textureLoad(tN, ip, 0); let water = nn.w > 0.5; let tr = textureLoad(tRock, ip, 0).r; let misc = textureLoad(tMisc, ip, 0);
  var t = tr; if (water) { t = textureLoad(tT, ip, 0).r; } let pos = V.eye + d * t; let n = nn.xyz; let l = SUN_DIR; let near = t < 30.0;
  let foam = textureLoad(tFoam, ip, 0).r; let wide = textureSampleLevel(tWide, lin, fc.xy / V.res, 0.0).r; var a = 0.0; var nf = n;
  if (near && foam > 0.02) { let e = 1.0 + 0.25 * noise(pos * 210.0) + 0.35 * noise(pos * 520.0); a = step2(0.30, 1.15, foam * e * mix(0.35, 1.05, step2(0.06, 0.50, wide))) * select(0.6, 1.0, water); }
  if (water && !inside_box(pos.xy)) { let p = vec3f(pos.xy - DIR * 0.45 * V.time, V.time * 0.05) * 5.0; let q = p + noise(p * 1.3) * 0.7; a = max(a, step2(0.55, 1.0, (1.0 - abs(noise(q * 1.7) * 2.2)) * 0.65 + (1.0 - abs(noise(q * 4.3 + 3.0) * 2.2)) * 0.45) * step2(-0.05, 0.35, fbm(p * 0.6 + 20.0, 3)) * step2(-0.3, 0.3, noise(pos * 180.0)) * 0.9); }
  if (a > 0.0) {
    let s = V.px * t * 2.0; let g = vec2f(hgt(ip + vec2i(1, 0)) - hgt(ip - vec2i(1, 0)), hgt(ip - vec2i(0, 1)) - hgt(ip + vec2i(0, 1))) / s; let b0 = noise(pos * 330.0) + 0.6 * noise(pos * 800.0); let ex = pos + V.right * 5e-4; let ey = pos + V.up * 5e-4;
    let bx = vec2f(noise(ex * 330.0) + 0.6 * noise(ex * 800.0) - b0, noise(ey * 330.0) + 0.6 * noise(ey * 800.0) - b0) * 1.2; let k = clamp(g + bx, vec2f(-1.6), vec2f(1.6)); nf = normalize(select(vec3f(0, 0, 1), n, water) - V.right * k.x - V.up * k.y);
  }
  var c = vec3f(0); let mode = mode_at(fc.xy);
  if (mode == 1.0) {
    if (water) { let ao = select(1.0, clamp(0.45 + 0.55 * step2(-0.05, ISO, water_f(pos + n * 1.7 * P.vox)), 0.3, 1.0), inside_box(pos.xy)); c = vec3f(mix(0.30, 0.56, a) * ao * (0.50 + 0.22 * nf.z + 0.62 * max(dot(nf, normalize(vec3f(-0.55, -0.25, 0.80))), 0.0))); }
    else { c = vec3f(mix(misc.r, 0.5 * (0.6 + 0.4 * misc.g), a)); }
  } else if (mode == 2.0) { c = select(vec3f(0.010) * misc.g * misc.b, vec3f(0.004, 0.018, 0.035) * (0.6 + 0.8 * max(n.z, 0.0)), water); }
  else if (mode == 3.0) {
    if (water) { let q = normalize(d * 0.75 - n * 0.35); let u = clamp(rock_far_t(pos, q, 0.004, 0.8) * -q.z / 0.30, 0.0, 1.0); c = mix(mix(vec3f(0.75, 0.95, 0.75), vec3f(0.02, 0.42, 0.50), step2(0.0, 0.45, u)), vec3f(0.015, 0.04, 0.16), step2(0.35, 1.0, u)) * (0.6 + 0.4 * max(dot(n, l), 0.0)); }
    else { c = mix(vec3f(0.10, 0.085, 0.075), vec3f(0.95, 0.36, 0.05), step2(0.05, 0.95, vol(pos - d * 0.008).g)) * (0.35 + 0.65 * misc.g) * misc.b; }
  } else {
    if (water) { if (a < 0.99) { c = shade_water(pos, n, d, t, fract(52.98 * fract(dot(fc.xy, vec2f(0.0671, 0.00584))))); } }
    else { let dry = textureLoad(tDry, ip, 0).rgb; let w = textureLoad(tWet, ip, 0); var k = 0.0; if (near) { k = step2(0.12, 0.55, vol(pos - d * 0.008).g + w.a); } c = mix(dry, w.rgb, k); }
    if (a > 0.0) {
      let sh = select(1.0, mix(0.18, 1.0, sun_rock(pos + select(vec3f(0, 0, 1), n, water) * 0.008)), near); let thick = 1.0 - exp(-wide * 0.7); let cav = clamp(0.50 + 0.75 * (hgt(ip) - 0.0025) / 0.0060, 0.42, 1.0);
      let fcx = mix(vec3f(0.40, 0.56, 0.62), vec3f(0.76, 0.81, 0.86), thick) * (ambient(nf) * (0.95 * cav) + SUN * (max(dot(nf, l) * 0.9 + 0.1, 0.0) * 0.200 * sh)); c = mix(c, fcx, a * (0.80 + 0.2 * thick));
    }
  }
  return vec4f(min(c, vec3f(14)), 1);
}
