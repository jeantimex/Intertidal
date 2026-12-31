/*
 * The shore of the beach scene: the height of its sand and the colour of its stones. Used together with sand.wgsl.
 *
 * Needs the noise functions of common.wgsl. Lengths are in metres.
 */

/// Height of the sand. It climbs from the bed in front of the incoming waves to a dry beach at the back.
fn sand_height(p: vec2f) -> f32 {
  // Distance up the beach. The shore runs a little askew and swings in and out.
  let s = p.y - 0.16 * (p.x - 1.0) + 0.07 * noise(vec3f(p * 1.7, 5.0)) + 0.025 * noise(vec3f(p * 5.0, 8.0));

  // A steep foot, on which waves rise and break, then an even face for them to run up.
  let foot = 0.065 + 0.215 * smooth_ramp(0.22, 0.98, s);
  let face = 0.215 * max(s - 0.76, 0.0);
  let dry = 0.10 * smooth_ramp(1.7, 2.9, s) - 0.10 * max(s - 2.1, 0.0);
  return foot + face + dry + 0.0035 * noise(vec3f(p * 13.0, 2.0));
}

/// Colour of the boulders: weathered granite, warm grey with dark minerals, over the shades that `rock_albedo` gives basalt.
fn stone_albedo(p: vec3f, basalt: vec3f) -> vec3f {
  let tone = fbm(p * 6.0 + 11.0, 3);
  let speckle = 1.0 + 0.45 * noise(p * 260.0) + 0.25 * noise(p * 620.0);
  let granite = mix(vec3f(0.150, 0.138, 0.125), vec3f(0.300, 0.268, 0.228), smooth_ramp(-0.30, 0.35, tone)) * speckle;
  // Weed grows below the reach of most waves.
  let weed = smooth_ramp(0.41, 0.34, p.z + 0.05 * tone);
  return mix(0.75 * granite + 0.8 * basalt, vec3f(0.060, 0.058, 0.036), 0.55 * weed);
}

/// Nothing grows on this rock. See sandbar.wgsl.
fn moss_cover(p: vec3f, up: f32, hollow: f32) -> vec4f {
  return vec4f(0);
}
