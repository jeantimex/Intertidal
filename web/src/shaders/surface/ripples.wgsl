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
