// Clay: shape only, one grey material.
fn view_clay(s: Surf) -> vec3f {
  if (!s.water) { return vec3f(mix(s.clay, 0.5 * (0.6 + 0.4 * s.ao), s.foam)); }
  let ao = select(1.0, clamp(0.45 + 0.55 * step2(-0.05, ISO, water_f(s.pos + s.n * 1.7 * P.vox)), 0.3, 1.0), inside_box(s.pos.xy));
  return vec3f(mix(0.30, 0.56, max(s.foam, s.dome)) * ao * (0.50 + 0.22 * s.nf.z + 0.62 * max(dot(s.nf, normalize(vec3f(-0.55, -0.25, 0.80))), 0.0)));
}
