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
  let lichen = 0.30 * smooth_ramp(0.50, 0.66, p.z) * smooth_ramp(0.02, 0.35, noise(p * 13.0 + 7.0));
  return mix(sand, vec3f(0.155, 0.150, 0.060) * (0.5 + 0.6 * brightness), lichen) * (1.35 * detail);
}

/// Plants on the rock. rgb: their colour; a: how much of the rock they cover. `up` is 1 where the rock lies flat and -1 under an
/// overhang, `hollow` 1 deep in a crack.
fn moss_cover(p: vec3f, up: f32, hollow: f32) -> vec4f {
  let patches = noise(p * 5.5 + 3.0) + 0.55 * noise(p * 14.0 + 11.0) + 0.30 * noise(p * 41.0);
  let tufts = noise(p * 230.0) + 0.7 * noise(p * 520.0);

  // Cushions of moss on ledges and in cracks, out of reach of the waves. More of it on the high ground.
  let dry = smooth_ramp(0.44, 0.58, p.z + 0.05 * patches);
  let grows = 1.25 * patches + 0.70 * up + 0.80 * hollow + 0.14 * tufts - 0.44;
  let moss = smooth_ramp(0.0, 0.42, grows) * dry;
  let young = smooth_ramp(-0.4, 0.6, noise(p * 9.0 + 31.0) + 0.5 * tufts);
  let mossColor = mix(vec3f(0.022, 0.034, 0.010), vec3f(0.076, 0.088, 0.024), young) * (1.0 + 0.45 * tufts);

  // A belt of dark green weed around the waterline.
  let belt = smooth_ramp(0.31, 0.35, p.z) * smooth_ramp(0.50, 0.42, p.z + 0.07 * patches);
  let strands = noise(p * vec3f(150, 150, 28)) + 0.6 * noise(p * vec3f(330, 330, 70));
  let weed = belt * smooth_ramp(-0.50, 0.15, patches + 0.40 * strands);
  let weedColor = mix(vec3f(0.018, 0.034, 0.010), vec3f(0.068, 0.092, 0.022), smooth_ramp(-0.5, 0.6, strands));

  return vec4f(mix(mossColor, weedColor, weed / max(weed + moss, 1e-3)), 0.92 * max(moss, 0.85 * weed));
}
