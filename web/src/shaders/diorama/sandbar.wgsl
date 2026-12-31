/*
 * The shore of the miniature: the height of its sand and the colour of its rock. Used together with sand.wgsl.
 *
 * The beach runs along the back, so that the waves, which come from the front, break on it. On the left the ground stays deep
 * and the waves run up against the cliff. Needs the noise functions of common.wgsl. Lengths are in metres; the calm sea lies at 0.34.
 */

/// Height of the sand.
fn sand_height(p: vec2f) -> f32 {
  // Distance up the beach. The waterline swings in and out.
  let s = p.y - 0.06 * (p.x - 1.4) + 0.07 * noise(vec3f(p * 1.7, 5.0)) + 0.02 * noise(vec3f(p * 5.0, 8.0));

  // Deep water, then one even slope of about 1 : 3.3 all the way up. It holds back the foot of a wave while the crest runs
  // on, so that waves rear up and curl over. Higher up the beach is flatter, with a low dune at the back.
  let climb = 0.5 * (s - 0.36 + sqrt((s - 0.36) * (s - 0.36) + 0.006));
  let foot = 0.045 + 0.30 * climb;
  let face = -0.11 * max(s - 1.22, 0.0);
  let dune = 0.085 * smooth_ramp(1.34, 1.66, s);
  let beach = foot + face + dune + 0.0035 * noise(vec3f(p * 13.0, 2.0));

  let deep = 0.10 + 0.02 * noise(vec3f(p * 6.0, 1.0));
  let sand = mix(min(deep, beach), beach, smooth_ramp(0.78, 1.16, p.x));
  // The cliff stands on the bottom of the block, not on sand. In front of it lies open sea.
  return mix(-0.05, sand, max(smooth_ramp(0.34, 0.55, p.x), smooth_ramp(0.12, 0.0, p.y)));
}

/// Colour of the rock in this scene: warm sandstone in place of the dark basalt, with the same patches and grain, and a
/// little lichen on the high ground.
fn stone_albedo(p: vec3f, basalt: vec3f) -> vec3f {
  let brightness = dot(basalt, vec3f(0.33)) / 0.075;
  let sand = mix(vec3f(0.070, 0.052, 0.036), vec3f(0.290, 0.200, 0.122), clamp(0.55 * brightness, 0.0, 1.0));
  // Dark seams between the layers, and grains of light and dark minerals.
  let seam = abs(noise(p * vec3f(15, 15, 32) + 1.5 * noise(p * 9.0)));
  let grains = 1.0 + 0.45 * noise(p * 150.0) + 0.35 * noise(p * 310.0);
  let detail = mix(0.42, 1.0, smooth_ramp(0.0, 0.085, seam)) * grains;
  let lichen = 0.40 * smooth_ramp(0.50, 0.66, p.z) * smooth_ramp(0.02, 0.35, noise(p * 13.0 + 7.0));
  return mix(sand, vec3f(0.155, 0.150, 0.060) * (0.5 + 0.6 * brightness), lichen) * (1.35 * detail);
}
