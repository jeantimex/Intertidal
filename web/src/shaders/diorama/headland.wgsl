/*
 * The rock of the miniature: a cliff with a lighthouse beside a beach of sand.
 *
 * bake.wgsl calls the two functions of this file and stores the result, as it does with terrain.wgsl for the inlet.
 * The large shape is a pile of boulders: boxes with round edges that narrow towards the top. Noise roughens them. The
 * finer relief comes from `rock_detail` in terrain.wgsl.
 *
 * Seen from above, x points right and y away. The sea is open along the front (small y) and the right side (large x),
 * where the block is cut. Rock covers the left side, and the beach (sandbar.wgsl) runs along the back.
 *
 * Lengths are in metres. Signed distances are negative inside rock. Numbers were tuned by eye.
 */

/// One boulder. It stands on the bottom of the block.
struct Boulder {
  /// Its middle, seen from above.
  center: vec2f,
  /// Half its size along its own x and y.
  half: vec2f,
  /// Height of its top above the bottom of the block.
  top: f32,
  /// Turn around the vertical, in radians.
  turn: f32,
  /// Width at the top relative to the foot.
  narrowing: f32,
}

var<private> BOULDERS: array<Boulder, 9> =
  array(
    // The cliff that carries the lighthouse, its shoulder, and two rocks in front
    Boulder(vec2f(0.18, 0.74), vec2f(0.31, 0.34), 0.75, 0.15, 0.80),
    Boulder(vec2f(0.45, 0.98), vec2f(0.16, 0.16), 0.60, 0.45, 0.80),
    Boulder(vec2f(0.48, 0.25), vec2f(0.20, 0.19), 0.49, -0.20, 0.72),
    Boulder(vec2f(0.15, 0.23), vec2f(0.28, 0.28), 0.61, 0.12, 0.78),
    // The corner at the back, lower and lower towards the beach
    Boulder(vec2f(0.24, 1.42), vec2f(0.38, 0.38), 0.66, 0.0, 0.86),
    Boulder(vec2f(0.66, 1.52), vec2f(0.22, 0.25), 0.60, -0.25, 0.80),
    Boulder(vec2f(0.93, 1.56), vec2f(0.16, 0.18), 0.53, 0.20, 0.76),
    Boulder(vec2f(1.06, 1.38), vec2f(0.11, 0.09), 0.45, 0.50, 0.70),
    // Low rock that closes the left side
    Boulder(vec2f(-0.02, 0.90), vec2f(0.10, 0.88), 0.50, 0.0, 0.85),
  );

/// Middle of the stones that stand in the water and lie on the sand. The first three stand on the shelf, behind the line where waves break.
/// Those on the beach reach well below the sand at their lowest side, or they would hover.
var<private> STONES: array<vec3f, 11> =
  array(
    vec3f(1.10, 1.17, 0.31),
    vec3f(1.82, 1.13, 0.31),
    vec3f(0.84, 1.10, 0.24),
    vec3f(1.44, 1.10, 0.31),
    vec3f(1.63, 1.21, 0.326),
    vec3f(1.29, 1.27, 0.336),
    vec3f(1.26, 1.44, 0.386),
    vec3f(1.87, 1.36, 0.351),
    vec3f(1.81, 1.43, 0.358),
    // Reefs that stay under water, far out
    vec3f(0.62, -0.52, 0.08),
    vec3f(1.42, -0.92, 0.06),
  );

/// Half of their length, width and height.
var<private> STONE_SIZES: array<vec3f, 11> =
  array(
    vec3f(0.115, 0.100, 0.200),
    vec3f(0.085, 0.070, 0.175),
    vec3f(0.120, 0.095, 0.195),
    vec3f(0.135, 0.105, 0.175),
    vec3f(0.070, 0.060, 0.134),
    vec3f(0.050, 0.042, 0.084),
    vec3f(0.060, 0.048, 0.084),
    vec3f(0.075, 0.062, 0.119),
    vec3f(0.032, 0.028, 0.036),
    vec3f(0.190, 0.130, 0.110),
    vec3f(0.150, 0.120, 0.090),
  );

/// Smaller of two distances, with the crease between them filled in where they are within `radius` of each other.
fn smooth_min(a: f32, b: f32, radius: f32) -> f32 {
  let blend = max(radius - abs(a - b), 0.0) / radius;
  return min(a, b) - blend * blend * radius * 0.25;
}

/// Signed distance to a boulder, roughly: narrowing it bends the distances a little.
fn boulder_distance(p: vec3f, boulder: Boulder) -> f32 {
  let c = cos(boulder.turn);
  let s = sin(boulder.turn);
  let offset = p.xy - boulder.center;
  let local = vec2f(c * offset.x + s * offset.y, c * offset.y - s * offset.x);
  let height = clamp(p.z / boulder.top, 0.0, 1.0);

  // A box, shrunk by the radius of its edges and grown again.
  let half = boulder.half * mix(1.08, boulder.narrowing, height * height);
  let radius = min(0.05, 0.45 * min(half.x, half.y));
  let q = vec3f(abs(local) - half, p.z - boulder.top) + radius;
  return length(max(q, vec3f(0))) + min(max(q.x, max(q.y, q.z)), 0.0) - radius;
}

/// Fractured rock: how far a point lies above (negative) or below the flat face of the block it belongs to, metres.
///
/// Space is divided into irregular blocks, each point going to the nearest of a set of scattered centres. Every block
/// gets a face of its own, tilted at random. Where two meet there is a step or a crack.
fn facets(p: vec3f, size: f32) -> f32 {
  let q = p / size * vec3f(1.0, 1.0, 0.8); // a little taller than wide
  let cell = vec3i(floor(q));
  var nearest = 1e3;
  var second = 1e3;
  var face = 0.0;
  for (var i = 0; i < 27; i++) {
    let other = cell + vec3i(i % 3, (i / 3) % 3, i / 9) - 1;
    let hash = hash3(other.x, other.y, other.z);
    let random = vec3f(vec3u(hash & 1023u, (hash >> 10u) & 1023u, (hash >> 20u) & 1023u)) / 1023.0;
    let offset = q - vec3f(other) - random;
    let distance = dot(offset, offset);
    if (distance < nearest) {
      second = nearest;
      nearest = distance;
      let tilt = random.zxy * 2.0 - 1.0;
      face = 0.30 * dot(offset, tilt * vec3f(1.0, 1.0, 0.7)) + 0.14 * tilt.x;
    } else {
      second = min(second, distance);
    }
  }
  let crack = 0.10 * smooth_ramp(0.10, 0.0, sqrt(second) - sqrt(nearest));
  return size * (face + crack);
}

/// Height of the ground.
fn terrain_height(p: vec2f) -> f32 {
  return sand_height(p);
}

/// The smooth shape of the cliffs: a pile of boulders. Signed distance in metres.
fn massif(p: vec3f) -> f32 {
  // Bend space a little, so that no edge of a box stays straight.
  let slow = p * vec3f(4.0, 4.0, 1.6);
  let bent = p + 0.034 * vec3f(noise(slow), noise(slow + 40.0), 0.6 * noise(slow + 80.0));
  var rock = 1e3;
  for (var i = 0; i < 9; i++) {
    rock = smooth_min(rock, boulder_distance(bent, BOULDERS[i]), 0.025);
  }
  return rock;
}

/// The shape of the rock with all relief that the baked volume can hold.
fn rock_field(position: vec3f, groundDistance: f32) -> f32 {
  var rock = massif(position);

  // ---- Relief ----

  if (abs(rock) < 0.09) {
    // Read the relief at the nearest point of the smooth shape. It is then the same all the way through the surface
    // and only moves it in or out. Relief that changes with depth would break off pieces, which hang in the air.
    // The slope is taken over 3 cm, or it would jump from one voxel to the next along edges.
    let e = vec2f(1.0, -1.0);
    let slope =
      0.25
        / 0.015
        * (e.xyy * massif(position + 0.015 * e.xyy)
          + e.yyx * massif(position + 0.015 * e.yyx)
          + e.yxy * massif(position + 0.015 * e.yxy)
          + e.xxx * massif(position + 0.015 * e.xxx));
    let p = position - rock * slope / max(length(slope), 1e-5);
    // Deep in a corner two faces are equally near and the slope collapses. No relief there, or it would leave pits.
    let isClear = smooth_ramp(0.55, 0.9, length(slope));

    // Beds of rock, tilted and uneven, with a groove between them.
    let bed = (dot(p, vec3f(0.20, -0.26, 0.94)) + 0.022 * noise(p * 5.0 + 3.0)) / 0.062;
    let groove = smooth_ramp(0.16, 0.0, abs(fract(bed) - 0.5)) * smooth_ramp(-0.2, 0.3, noise(p * 6.0 + 21.0));
    let q = p + 0.018 * vec3f(noise(p * 9.0), noise(p * 9.0 + 40.0), noise(p * 9.0 + 80.0));
    let blocks = 0.8 * facets(q + 3.3, 0.24) + 0.6 * facets(q + 7.0, 0.075);
    rock +=
      isClear * (blocks
        + 0.005 * groove
        - 0.032 * fbm(p * vec3f(6.5, 6.5, 3.5), 2)
        - 0.008 * (ridged(q * vec3f(13, 13, 6), 3) - 0.35));
  } else {
    rock -= 0.045 * sign(rock);
  }

  let p = position;

  // ---- Single stones ----

  var stone = 1e3;
  for (var i = 0; i < 11; i++) {
    stone = min(stone, broken_stone(p - STONES[i], STONE_SIZES[i], i + 20));
  }
  rock = min(rock, weather_stone(stone, p));

  // ---- Level ground for the lighthouse and the cottage ----

  let fromYard = abs(p.xy - YARD_CENTER) - YARD_HALF;
  let yard = length(max(fromYard, vec2f(0))) + min(max(fromYard.x, fromYard.y), 0.0) + 0.012 * noise(p * 18.0);
  let ground = TOWER_FOOT.z - 0.002 + 0.003 * noise(p * 30.0) - p.z;
  rock = min(rock, max(max(yard - 0.018, -ground), 0.55 - p.z));
  rock = max(rock, -max(yard, ground));

  // ---- The sea bed, cut off flush with the water ----

  let cut =
    max(max(BLOCK_FRONT - p.y, BLOCK_LEFT - p.x), p.x - WATER_RIGHT) - 0.0075 + 0.0006 * noise(p * vec3f(60, 60, 25));
  let seaBed = max(groundDistance, max(cut, p.y - DOMAIN.y));
  return smooth_min(rock, seaBed, 0.015);
}
