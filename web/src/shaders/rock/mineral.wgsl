// Wet basalt, sandstone and quartz. Mineral bands follow each stone in world space.
fn pebble_color(p: vec3f, eye: vec3f, n: vec3f, stone: Pebble, sun: vec3f, wet: f32, l: vec3f) -> vec3f {
  let seed = hash1(stone.key);
  let hue = hash1(stone.key ^ 71u);
  let grain = noise(p * 610.0);
  let strata = dot(p, vec3f(32.0, 62.0 * hue - 31.0, 46.0)) + seed * 33.0 + 0.35 * noise(p * 78.0);
  let quartz = smooth_ramp(0.067, 0.012, abs(fract(strata) - 0.5)) * smoothstep(0.61, 0.85, hue);
  let tint = mix(vec3f(0.74, 0.79, 0.84), vec3f(0.97, 0.87, 0.72), hue);
  var albedo = tint * (0.093 + 0.217 * seed * seed);
  albedo = mix(albedo, vec3f(0.59, 0.56, 0.50), 0.22 * quartz) * (1.0 + 0.39 * grain + 0.26 * noise(p * 93.0));
  let ao = 0.35 + 0.65 * smoothstep(0.0, 0.29, stone.gap);
  let roughness = mix(0.56, 0.13, wet) + 0.11 * hue + 0.08 * grain;
  let f = schlick(dot(normalize(eye + l), eye), mix(0.04, 0.018, wet));
  let light = ambient_light(n) * 1.1 + view.sunColor * sun * max(dot(n, l), 0.0);
  let diffuse = albedo * light * mix(0.46, 0.31, wet);
  return ao * (diffuse * (1.0 - f) + view.sunColor * sun * f * ggx(n, eye, l, roughness));
}
