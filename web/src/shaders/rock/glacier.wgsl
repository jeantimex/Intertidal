/*
 * The shape of Glacier: the broken front of a glacier that ends in the sea, with a cave and a stranded iceberg.
 *
 * Like terrain.wgsl it has two levels: `rock_field` is baked into the volume, `rock_detail` is finer relief that rock.wgsl
 * adds live. Distances are negative inside the ice, in metres. The scene is a model of about 1 : 30, so the cliffs would
 * be some 20 m high.
 *
 * This file has no entry point and needs common.wgsl and icecave.wgsl. The numbers were tuned by eye.
 */

/// Outline of the ice front from above, x to the right and y away from the viewer. It runs far outside the picture.
var<private> FRONT: array<vec2f, 23> =
  array(
    vec2f(-1.6, -0.12),
    vec2f(-0.42, -0.14),
    vec2f(0.00, 0.02),
    vec2f(0.17, 0.27),
    vec2f(0.24, 0.52),
    vec2f(0.38, 0.70),
    vec2f(0.44, 0.93),
    vec2f(0.60, 1.05),
    vec2f(0.84, 1.13),
    vec2f(1.03, 1.02),
    vec2f(1.13, 0.86),
    vec2f(1.27, 0.84),
    vec2f(1.38, 0.98),
    vec2f(1.52, 1.13),
    vec2f(1.70, 1.04),
    vec2f(1.84, 0.84),
    vec2f(2.05, 0.70),
    vec2f(2.34, 0.66),
    vec2f(2.60, 0.82),
    vec2f(3.6, 0.70),
    vec2f(3.6, 4.0),
    vec2f(0.6, 4.0),
    vec2f(-1.6, 4.0),
  );

/// Distance from p to the front as seen from above: positive inside the ice.
fn front_distance(p: vec2f) -> f32 {
  var nearestSquared = 1e9;
  var side = -1.0;
  for (var i = 0; i < 23; i++) {
    let start = FRONT[i];
    let end = FRONT[(i + 22) % 23];
    let along = end - start;
    let toPoint = p - start;
    let nearest = toPoint - along * clamp(dot(toPoint, along) / dot(along, along), 0.0, 1.0);
    nearestSquared = min(nearestSquared, dot(nearest, nearest));
    if ((start.y > p.y) != (end.y > p.y) && p.x < along.x * toPoint.y / along.y + start.x) {
      side = -side;
    }
  }
  return side * sqrt(nearestSquared);
}

/// The larger of two values, rounded off over `radius` where they are close.
fn round_max(a: f32, b: f32, radius: f32) -> f32 {
  let blend = max(radius - abs(a - b), 0.0) / radius;
  return max(a, b) + blend * blend * radius * 0.25;
}

/// Height of the sea bed: a rolling floor of silt that rises to a bank of rubble at the foot of the ice. The fjord is wide, so
/// it has to be shallow, or there would not be enough particles to fill it.
fn terrain_height(p: vec2f) -> f32 {
  return
    0.140
      + 0.065 * smooth_ramp(-0.40, 0.0, front_distance(p))
      + 0.022 * noise(vec3f(p * 3.0, 1.0))
      + 0.008 * noise(vec3f(p * 11.0, 2.0));
}

/// Shallow bowls with sharp rims between them, as ice breaks and as it melts. Every point belongs to the nearest of many
/// scattered centres and lies the higher the farther it is from it. Runs from about -0.3 in a bowl to 0.6 on a rim.
fn bowls(q: vec3f) -> f32 {
  let base = floor(q);
  var nearest = 1e9;
  for (var i = 0; i < 27; i++) {
    let cell = base + vec3f(vec3i(i % 3, (i / 3) % 3, i / 9) - 1);
    let bits = hash3(i32(cell.x), i32(cell.y), i32(cell.z));
    let random = vec3f(vec3u(bits & 1023u, (bits >> 10u) & 1023u, (bits >> 20u) & 1023u)) / 1023.0;
    let offset = q - cell - random;
    nearest = min(nearest, dot(offset, offset));
  }
  return min(nearest, 0.9) - 0.3;
}

/// The iceberg that ran aground in front of the cliffs: a leaning block with a notch, cut from planes.
fn berg_distance(p: vec3f) -> f32 {
  let q = p - vec3f(1.62, 0.55, 0.30);
  var d = dot(q, normalize(vec3f(-0.62, -0.70, 0.30))) - 0.105;
  d = round_max(d, dot(q, normalize(vec3f(0.80, -0.50, 0.22))) - 0.120, 0.03);
  d = round_max(d, dot(q, normalize(vec3f(0.30, 0.90, 0.25))) - 0.110, 0.03);
  d = round_max(d, dot(q, normalize(vec3f(-0.80, 0.45, 0.35))) - 0.125, 0.03);
  return round_max(d, dot(q, normalize(vec3f(-0.42, 0.10, 0.90))) - 0.185, 0.025);
}

/// The large shape with all relief that the volume can hold. This is what bake.wgsl stores.
fn rock_field(p: vec3f, groundDistance: f32) -> f32 {
  // Bend the outline a little, differently at each height, so that no edge runs straight.
  let bend = vec2f(noise(p * vec3f(4.0, 4.0, 1.4)), noise(p * vec3f(4.0, 4.0, 1.4) + 31.0));
  let inside = front_distance(p.xy + 0.045 * bend);

  // The cliff leans back a little, and waves have cut a notch into its foot.
  let notch = 0.034 * exp(-pow((p.z - 0.355) / 0.040, 2.0));
  let cliff = -inside + 0.085 * (p.z - 0.34) + notch;

  // The top rises inland. Every slab between two clefts has settled at a height of its own, and one stands out as a tower.
  let split = cleft(p);
  let slabHeight = hash1(hash3(i32(split.y), 5, 9)) - 0.5;
  let towards = (p.xy - vec2f(1.24, 0.97)) / vec2f(0.105, 0.17);
  let tower = exp(-dot(towards, towards));
  let top =
    0.88
      + 0.17 * smooth_ramp(0.0, 0.9, inside)
      + 0.13 * slabHeight
      + 0.09 * noise(vec3f(p.xy * 2.3, 7.0))
      - 0.10 * smooth_ramp(0.55, 0.0, p.x)
      + 0.10 * smooth_ramp(1.6, 2.2, p.x)
      + 0.25 * tower // Edges along a cleft crumble first.
      - 0.09 * smooth_ramp(0.035, 0.0, split.x);
  var ice = round_max(cliff, (p.z - top) * 0.85, 0.07);

  // Take out the clefts and the cave.
  ice = round_max(ice, -split.x, 0.02);
  let cave = cave_distance(p);
  ice = round_max(ice, -cave, 0.03);
  ice = min(ice, berg_distance(p));

  if (groundDistance < ice - 0.09) {
    return groundDistance;
  }
  // Far from the surface the relief cannot matter. Allow for it by moving the value towards zero.
  if (abs(ice) > 0.13) {
    return min(groundDistance, ice - 0.065 * sign(ice));
  }

  // Meltwater runs down the face and leaves flutes, which are long along z. Broken blocks leave bowls between them.
  let q = p + 0.02 * vec3f(noise(p * 7.0), noise(p * 7.0 + 40.0), 0.0);
  let outside = smooth_ramp(-0.01, 0.07, cave);
  let relief =
    0.080 * noise(p * vec3f(3.1, 3.1, 1.3) + 3.0) * outside
      + 0.040 * fbm(p * vec3f(6.5, 6.5, 3.4), 3) * mix(0.4, 1.0, outside)
      + 0.058 * outside * (ridged(vec3f(q.xy * 8.5, q.z * 0.9), 2) - 0.33)
      + 0.034 * bowls(q * vec3f(7.5, 7.5, 4.2) + 0.35 * noise(p * 9.0))
      + 0.016 * outside * (ridged(vec3f(q.xy * 21.0, q.z * 2.0) + 7.0, 2) - 0.33)
      + 0.013 * bowls(q.yzx * vec3f(19.0, 11.0, 19.0));
  return min(groundDistance, ice - relief);
}

/// Which kind of surface a point has: 0 for clear ice, 1 for white crust.
fn rough_mask(p: vec3f) -> f32 {
  return ice_crust(p);
}

/// Turns noise off the axes: its lattice would otherwise show as a weave of upright and level lines on the walls.
const TILT = mat3x3f(0.36, 0.48, -0.80, -0.80, 0.60, 0.0, 0.48, 0.64, 0.60);

/// Relief below the voxel size, in metres outwards. Must stay within 12 mm, see rock.wgsl.
fn rock_detail(p: vec3f, roughness: f32) -> f32 {
  let q = p + 0.010 * vec3f(noise(p * 13.0), noise(p * 13.0 + 40.0), noise(p * 13.0 + 80.0));

  // Meltwater cuts narrow runnels, broken ice leaves chips with sharp edges, and crust is granular like old snow.
  let runnels = ridged(vec3f(q.xy * 52.0, q.z * 6.5), 2) - 0.33;
  let chips = ridged(TILT * (q * vec3f(46.0, 46.0, 24.0)), 3) - 0.32;
  let granular = fbm(TILT * p * 120.0, 3);
  // Clear ice melts into shallow bowls with sharp rims.
  let dimples = abs(noise(q * vec3f(34.0, 34.0, 26.0)));
  // Yearly layers, bent by the flow of the ice, melt back unevenly. They show in places only.
  let layer = noise(vec3f(q.xy * 2.0, ice_layer(q) * 60.0)) * smooth_ramp(-0.1, 0.4, noise(p * 3.7 + 90.0));
  return
    0.0042 * runnels
      + mix(0.0018, 0.0068, roughness) * chips
      + mix(0.0014, 0.0052, roughness) * granular
      - 0.0036 * (1.0 - roughness) * dimples
      + 0.0018 * layer
      - 0.0048 * ice_crack(q);
}
