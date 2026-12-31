/*
 * The shape of the beach scene: a bay of sand with large boulders in the way of the waves, closed off by rocks at both ends.
 *
 * Same interface as terrain.wgsl and cove.wgsl: `terrain_height` is the ground, `rock_field` the signed distance that bake.wgsl
 * stores, negative inside. The boulders come from stones.wgsl. Needs bayshore.wgsl. Lengths are in metres; the calm sea lies at 0.34.
 */

/// Middle of each boulder.
var<private> BOULDERS: array<vec3f, 14> =
  array(
    // The large group that takes the waves
    vec3f(1.27, 0.88, 0.27),
    vec3f(1.51, 1.03, 0.28),
    vec3f(1.09, 1.05, 0.29),
    vec3f(1.37, 1.17, 0.31),
    // A lower one on the left, and stones lying on the sand
    vec3f(0.62, 0.92, 0.25),
    vec3f(0.77, 1.04, 0.28),
    vec3f(0.93, 1.33, 0.375),
    vec3f(0.55, 1.36, 0.39),
    vec3f(1.66, 1.42, 0.40),
    // The ends of the bay
    vec3f(-0.10, 0.95, 0.27),
    vec3f(-0.25, 0.40, 0.20),
    vec3f(0.08, 1.45, 0.36),
    vec3f(2.12, 1.28, 0.33),
    vec3f(2.45, 0.95, 0.28),
  );

/// Half of each boulder's length, width and height.
var<private> SIZES: array<vec3f, 14> =
  array(
    vec3f(0.190, 0.155, 0.225),
    vec3f(0.150, 0.125, 0.175),
    vec3f(0.100, 0.085, 0.140),
    vec3f(0.095, 0.080, 0.110),
    vec3f(0.130, 0.105, 0.145),
    vec3f(0.055, 0.050, 0.050),
    vec3f(0.055, 0.043, 0.038),
    vec3f(0.080, 0.065, 0.055),
    vec3f(0.090, 0.075, 0.065),
    vec3f(0.300, 0.260, 0.270),
    vec3f(0.330, 0.330, 0.260),
    vec3f(0.230, 0.220, 0.170),
    vec3f(0.260, 0.230, 0.190),
    vec3f(0.310, 0.330, 0.250),
  );

fn terrain_height(p: vec2f) -> f32 {
  return sand_height(p);
}

fn rock_field(p: vec3f, groundDistance: f32) -> f32 {
  var stone = 1e3;
  for (var i = 0; i < 14; i++) {
    stone = min(stone, broken_stone(p - BOULDERS[i], SIZES[i], i));
  }
  stone = weather_stone(stone, p);
  // Water washes a shallow hollow into the sand around a stone.
  let hollow = 0.010 * smooth_ramp(0.06, 0.0, stone);
  return min(groundDistance + hollow, stone);
}
