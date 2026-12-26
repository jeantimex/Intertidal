// Incoming sea state (needs `P: Params`). Also used by the renderer to continue the sea beyond the solver box.
const DIR = vec2f(-0.42, 0.907);
const H0 = 0.28;
fn band(p: vec2f) -> f32 { return max(step2(0.24, 0.05, p.y), step2(DOMAIN.x - 0.20, DOMAIN.x - 0.05, p.x)); }
/// Long-wave elevation and its time derivative.
fn long_wave(p: vec2f) -> vec2f {
  let c = sqrt(9.81 * H0); let lag = dot(p - vec2f(1.5, 0.15), DIR) / c;
  let a = P.swell.x - lag * 5.1; let b = P.swell.y - lag * 8.3;
  var e = vec2f(0.016 * sin(a) + 0.009 * sin(b), 0.016 * 5.1 * cos(a) + 0.009 * 8.3 * cos(b)) * P.swell.z;
  for (var i = 0; i < 8; i++) {
    let s = P.surge[i]; if (s.y == 0.0) { continue; } let t = s.x - lag;
    let g = vec3f(t / s.z, (t + 2.6 * s.z) / (1.5 * s.z), (t - 3.0 * s.z) / (1.6 * s.z));
    let q = 1.0 / cosh(clamp(g, vec3f(-20), vec3f(20))); let w = vec3f(1.0, -0.30, -0.15) * s.y;
    e += vec2f(dot(w, q * q), dot(w * vec3f(1.0, 1.0 / 1.5, 1.0 / 1.6) / s.z, -2.0 * q * q * tanh(clamp(g, vec3f(-20), vec3f(20)))));
  }
  return e;
}
fn wave_eta(p: vec2f) -> f32 {
  var e = SEA + long_wave(p).x;
  for (var i = 0; i < 12; i++) { e += P.chopA[i].x * cos(dot(P.chopK[i].xy, p) + P.chopA[i].y); }
  return e;
}
fn wave_vel(p: vec3f) -> vec3f {
  let l = long_wave(p.xy); let u = sqrt(9.81 * H0) * l.x / (H0 + l.x); let rel = clamp((p.z - (SEA - H0)) / (H0 + l.x), 0.0, 1.1);
  var v = vec3f(DIR * u, l.y * rel); let dz = min(p.z - SEA - l.x, 0.0);
  for (var i = 0; i < 12; i++) {
    let k = P.chopK[i]; let ph = dot(k.xy, p.xy) + P.chopA[i].y; let a = P.chopA[i].x * k.w * exp(k.z * dz);
    v += vec3f(k.xy / k.z * a * cos(ph), a * sin(ph));
  }
  return v;
}
