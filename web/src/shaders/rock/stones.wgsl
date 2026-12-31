/*
 * Single stones for the scenes with a beach: lumps cut by random planes, which gives the facets and blunt edges of broken rock.
 *
 * Needs the noise functions of common.wgsl. Lengths are in metres. Signed distances are negative inside.
 */

/// Planes that cut one stone.
const CUTS = 13;

/// Signed distance to a stone, roughly. `offset` is measured from its middle, `size` is half its length, width and height,
/// and every `seed` gives another shape.
fn broken_stone(offset: vec3f, size: vec3f, seed: i32) -> f32 {
  let reach = max(size.x, max(size.y, size.z));
  // Far away a ball around it is close enough.
  let far = length(offset) - reach;
  if (far > 0.10) {
    return far;
  }
  let angle = 6.2832 * hash1(u32(seed) * 7u + 3u);
  let q =
    vec3f(
      offset.x * cos(angle) + offset.y * sin(angle),
      offset.y * cos(angle) - offset.x * sin(angle),
      offset.z,
    ) / size;
  // A sum of high powers is a maximum with rounded edges.
  var sum = 0.0;
  for (var k = 0; k < CUTS; k++) {
    // Directions spread evenly over a ball, each a little off.
    let z = 1.0 - (2.0 * f32(k) + 1.0 + 0.9 * (hash1(hash3(seed, k, 1)) - 0.5)) / f32(CUTS);
    let around = 2.39996 * f32(k) + 0.9 * hash1(hash3(seed, k, 2)) + f32(seed);
    let normal = vec3f(vec2f(cos(around), sin(around)) * sqrt(max(1.0 - z * z, 0.0)), z);
    sum += pow(max(dot(normal, q) / (0.74 + 0.26 * hash1(hash3(seed, k, 3))), 0.0), 18.0);
  }
  return (pow(sum + 1e-9, 1.0 / 18.0) - 1.0) * min(size.x, min(size.y, size.z));
}

/// The relief of its surface, added to the distance.
fn weather_stone(stone: f32, p: vec3f) -> f32 {
  if (abs(stone) >= 0.07) {
    return stone;
  }
  return stone - 0.030 * fbm(p * 8.0, 3) - 0.010 * (ridged(p * vec3f(17, 20, 26), 3) - 0.35);
}
