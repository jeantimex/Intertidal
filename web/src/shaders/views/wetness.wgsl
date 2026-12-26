// Wetness: water depth in blues, wet rock in orange.
fn view_wetness(s: Surf) -> vec3f {
  if (!s.water) { return mix(vec3f(0.10, 0.085, 0.075), vec3f(0.95, 0.36, 0.05), step2(0.05, 0.95, vol(s.pos - s.d * 0.008).g)) * (0.35 + 0.65 * s.ao) * s.solid; }
  let q = normalize(s.d * 0.75 - s.n * 0.35); let u = clamp(rock_far_t(s.pos, q, 0.004, 0.8) * -q.z / 0.30, 0.0, 1.0);
  return mix(mix(vec3f(0.75, 0.95, 0.75), vec3f(0.02, 0.42, 0.50), step2(0.0, 0.45, u)), vec3f(0.015, 0.04, 0.16), step2(0.35, 1.0, u)) * (0.6 + 0.4 * max(dot(s.n, V.sunDir), 0.0));
}
