// How water looks in the Beauty view: refraction, absorption, bubbles and reflections.
fn bubbles(p: vec3f) -> f32 { let b = vol(p).r * 1.1 * V.milk; return b / (1.0 + 0.012 * b); }
fn shade_water(x: vec3f, n0: vec3f, d: vec3f, t: f32, seed: f32) -> vec3f {
  let rp = ripples(x.xy, V.time) * V.ripple; var n = normalize(n0 - vec3f(rp, 0) * max(n0.z, 0.0)); let nd = dot(n, d); if (nd > -0.03) { n = normalize(n - d * (nd + 0.03)); }
  let v = -d; let nv = dot(n, v); let fz = min(schlick(nv, 0.02) * V.mirror, 1.0);
  let r = reflect(d, n); let o1 = x + n * 0.006; let hr = rock_far_t(o1, r, 0.004, 1.2); var refl: vec3f; if (hr < 1.2) { refl = rock_far(o1 + r * hr); } else { refl = sky(r); }
  let q = refract(d, n, 0.75); let o = x - n * 0.004; var tr = rock_far_t(o, q, 0.0, 1.5); if (tr >= 1.5 && q.z < 0.0) { tr = min(o.z / -q.z, 1.5); }
  var te = 1e3; if (inside_box(x.xy)) { te = water_march(o, q, 0.010, tr, -1.0); if (te < tr && water_march(o, q, te + 0.004, min(te + 0.035, tr), 1.0) < min(te + 0.035, tr)) { te = tr; } }
  let thin = te < tr; let len = min(te, tr); let end = o + q * len; var behind = vec3f(0);
  if (thin) { // look out through the back of a crest or sheet
    let y = o + q * (te + 0.005); let h = rock_far_t(y, d, 0.0, 1.5); let h2 = water_march(y, d, 0.005, h, 1.0);
    if (h2 < h) { let p2 = y + d * h2; let nb = water_n(p2); let rb = ripples(p2.xy, V.time) * V.ripple; let n2 = normalize(nb - vec3f(rb, 0) * max(nb.z, 0.0)); let dp = rock_far_t(p2, normalize(d * 0.75 - n2 * 0.35), 0.004, 0.5); let b2 = bubbles(p2 - n2 * 0.01);
      behind = sky(reflect(d, n2)) * schlick(-dot(n2, d), 0.02) + max(mix(vec3f(0.030, 0.050, 0.045) + V.tint * 0.12, vec3f(0.008, 0.045, 0.058) + V.tint * 0.2, step2(0.0, 0.25, dp)), vec3f(0.002)) * (0.3 * V.skyLight + 0.7 * V.sunIn) + (vec3f(0.16, 0.26, 0.28) + V.tint * 0.3) * (b2 / (b2 + 40.0)) * (0.25 * V.skyLight + 0.9 * max(dot(n2, V.sunDir), 0.0) * V.sunIn); }
    else if (h < 1.5) { behind = rock_far(y + d * h); } else { behind = sky(d) * 0.4; }
  } else if (tr < 1.49) { let ca = ripples(end.xy * 0.8 + vec2f(3, 1), V.time); behind = rock_far(end) * 0.85 * exp(-V.absorb * max(x.z - end.z, 0.0) * 0.8) * (1.0 + 3.5 * max(0.10 - abs(ca.x + ca.y), -0.1)); }
  let sunlit = mix(0.30, 1.0, sun_rock(x + n0 * 0.006)); var lum = vec3f(0); var tr3 = vec3f(1); let far = min(len, 0.45);
  for (var i = 0; i < 6; i++) {
    let a = (f32(i) + seed) / 6.0; let p = o + q * (far * a * a); let ds = far * (2.0 * a + 0.05) / 6.0; let b = bubbles(p); let li = exp(-V.absorb * max(x.z - p.z, 0.0) * 0.9) * (0.42 * V.skyLight + 0.95 * sunlit * V.sunIn); let ext = V.absorb + b; let at = exp(-ext * ds);
    lum += tr3 * (V.scatter * 0.55 + (vec3f(0.62, 0.90, 0.95) + V.tint) * (b * 0.24)) * li / ext * (1.0 - at); tr3 *= at;
  }
  tr3 *= exp(-V.absorb * max(len - far, 0.0));
  return refl * fz + (lum + behind * tr3) * (1.0 - fz) + min(V.sun * (sunlit * 0.62 * ggx(n, v, V.sunDir, 0.020 + 9.0 * V.px * t) * schlick(dot(normalize(v + V.sunDir), v), 0.02) * 0.23), vec3f(8));
}
