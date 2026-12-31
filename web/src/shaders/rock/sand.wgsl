/*
 * The look of sand: where it is what one sees, and its colour.
 *
 * rockfield.wgsl and rock.wgsl use it to colour what lies at the height of the ground as sand. That height, `sand_height`,
 * comes from bayshore.wgsl or sandbar.wgsl. Scenes without sand use nosand.wgsl instead. Needs the noise functions of
 * common.wgsl. Lengths are in metres.
 */

/// 1 where the visible surface at p is sand, 0 where it is rock. The border is uneven, as sand piles up against stones.
fn sand_share(p: vec3f) -> f32 {
  return smooth_ramp(0.017, 0.010, p.z - sand_height(p.xy) + 0.004 * noise(p * 60.0));
}

/// 1 where the surface of the water at p is a mere film on the sand, 0 where it is a few centimetres deep.
fn sand_film(p: vec3f) -> f32 {
  return smooth_ramp(0.075, 0.035, p.z - sand_height(p.xy));
}

/// Base colour of the sand: pale coral sand with darker and lighter grains, damp where waves reach it now and then. Where
/// a block is cut, the older layers below come into view.
fn sand_albedo(p: vec3f) -> vec3f {
  let tone = 0.5 + 0.7 * fbm(p * 9.0 + 4.0, 3);
  let grains = 1.0 + 0.30 * noise(p * 1300.0) + 0.16 * noise(p * 420.0);
  let dry = mix(vec3f(0.64, 0.585, 0.505), vec3f(0.80, 0.755, 0.675), tone) * grains;

  // Under water the sand stays pale: the water colours it.
  let height = p.z + 0.010 * noise(p * vec3f(5.0, 5.0, 0.0) + 9.0);
  let damp = smooth_ramp(0.415, 0.385, height) * smooth_ramp(0.330, 0.352, height);
  // The miniature keeps track of what the waves have wetted instead.
  let surface = dry * mix(vec3f(1), vec3f(0.60, 0.54, 0.47), select(damp, 0.0, DIORAMA));

  let depth = sand_height(p.xy) - p.z;
  if (depth < 0.008) {
    return surface;
  }
  // Packed sand in thin beds that follow the ground, then brown stone.
  let bed = depth + 0.006 * noise(p * vec3f(7.0, 7.0, 3.0) + 2.0);
  let stripes = 0.5 + 0.5 * noise(vec3f(p.xy * 1.5, bed * 75.0));
  let packed = mix(vec3f(0.46, 0.345, 0.225), vec3f(0.64, 0.525, 0.385), stripes);
  let old = mix(vec3f(0.150, 0.105, 0.070), vec3f(0.270, 0.195, 0.130), stripes);
  let layers = mix(packed, old, smooth_ramp(0.10, 0.135, bed)) * (0.5 + 0.5 * grains);
  return mix(surface, layers, smooth_ramp(0.008, 0.020, depth));
}
