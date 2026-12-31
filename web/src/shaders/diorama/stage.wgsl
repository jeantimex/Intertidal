/*
 * What only the miniature draws: the lighthouse with its cottage, the plain backdrop and the turning light.
 *
 * The buildings are not part of the baked rock, whose voxels are far too coarse for a railing. They are a formula for
 * the distance to the nearest wall, which rays follow step by step. Scenes without buildings use openstage.wgsl, which
 * has the same functions with nothing in them.
 *
 * Needs plot.wgsl, view.wgsl, rockfield.wgsl and the noise of common.wgsl. Lengths are in metres. Numbers were tuned by
 * eye.
 */

/// Whether the scene is a block cut out of the world.
const DIORAMA = true;

/// Height of the white tower, up to the gallery, and its radius at the foot and at the top.
const TOWER_HEIGHT = 0.330;
const TOWER_WIDE = 0.052;
const TOWER_NARROW = 0.032;

/// Centre of the lamp.
const LAMP = TOWER_FOOT + vec3f(0, 0, TOWER_HEIGHT + 0.031);

/// A box around all buildings. Rays that miss it need no search.
const BUILDINGS_MIN = TOWER_FOOT + vec3f(-0.150, -0.130, -0.012);
const BUILDINGS_MAX = TOWER_FOOT + vec3f(0.070, 0.085, 0.450);

/// The cottage: its middle seen from above, relative to the tower; half its length and width; height of the walls and of
/// the ridge.
const COTTAGE = vec2f(-0.080, -0.080);
const COTTAGE_HALF = vec2f(0.050, 0.034);
const COTTAGE_WALL = 0.040;
const COTTAGE_RIDGE = 0.076;

// What a surface is made of
const PLASTER = 1.0;
const METAL = 2.0;
const GLASS = 3.0;
const ROOF = 4.0;
const STONE = 5.0;
const HULL = 6.0;
const WOOD = 7.0;
const CANVAS = 8.0;

/// Things left on the beach: a rowing boat and two parasols. A box around all of them.
const BEACH_MIN = vec3f(1.33, 1.56, 0.40);
const BEACH_MAX = vec3f(1.90, 1.73, 0.64);

/// Middle of the boat at the height of its rim, 3 cm above the sand so that the keel sinks in a little, and the direction of its
/// bow. The heights here and below follow `sand_height` in sandbar.wgsl: change them when the beach changes.
const BOAT = vec3f(1.44, 1.655, 0.501);

/// Its size relative to the numbers below.
const BOAT_SCALE = 1.4;
const BOAT_BOW = vec2f(0.97, -0.243);

/// Foot of each parasol, on the sand.
const PARASOLS = array(vec3f(1.63, 1.665, 0.470), vec3f(1.800, 1.640, 0.465));

/// Height of a parasol and radius of the ball that its canvas is part of.
const PARASOL_HEIGHT = 0.083;
const PARASOL_BALL = 0.064;

/// Distance to an upright cylinder around the axis, between two heights. `r` is the distance from the axis.
fn drum(r: f32, z: f32, radius: f32, bottom: f32, top: f32) -> f32 {
  let d = vec2f(r - radius, abs(z - 0.5 * (bottom + top)) - 0.5 * (top - bottom));
  return length(max(d, vec2f(0))) + min(max(d.x, d.y), 0.0);
}

/// Distance to a box around the origin.
fn box_distance(p: vec3f, half: vec3f) -> f32 {
  let q = abs(p) - half;
  return length(max(q, vec3f(0))) + min(max(q.x, max(q.y, q.z)), 0.0);
}

/// The nearer of two surfaces. x: distance; y: material.
fn nearer(a: vec2f, b: vec2f) -> vec2f {
  return select(b, a, a.x < b.x);
}

/// Radius of the tower at a height. It narrows quickly near the foot and hardly at the top, like an oak.
fn tower_radius(z: f32) -> f32 {
  let up = 1.0 - clamp(z / TOWER_HEIGHT, 0.0, 1.0);
  return TOWER_NARROW + (TOWER_WIDE - TOWER_NARROW) * up * sqrt(up);
}

/// A point in the frame of the boat: x towards the bow, z up from the rim. It lies tilted, as boats do on land.
fn boat_place(p: vec3f) -> vec3f {
  let offset = (p - BOAT) / BOAT_SCALE;
  let along = vec3f(dot(offset.xy, BOAT_BOW), dot(offset.xy, vec2f(-BOAT_BOW.y, BOAT_BOW.x)), offset.z);
  return vec3f(along.x, along.y * 0.97 + along.z * 0.24, along.z * 0.97 - along.y * 0.24);
}

/// Distance to an ellipsoid around the origin, roughly.
fn ellipsoid(p: vec3f, radii: vec3f) -> f32 {
  let near = length(p / radii);
  return near * (near - 1.0) / max(length(p / (radii * radii)), 1e-4);
}

/// The same as `buildings`, for the things on the beach.
fn beach_things(p: vec3f) -> vec2f {
  // ---- Rowing boat: a hollow shell with three benches ----

  let b = boat_place(p);
  let shell = ellipsoid(b, vec3f(0.066, 0.0255, 0.026));
  // The rim rises towards the ends.
  let rim = (b.z - 0.001 - 2.6 * b.x * b.x) * 0.93;
  var result = vec2f(max(max(shell, -shell - 0.0024), rim) * 0.8, HULL);
  let nearestBench = b.x - clamp(round(b.x / 0.027), -1.0, 1.0) * 0.027;
  let bench = max(max(abs(nearestBench) - 0.0045, abs(b.z + 0.007) - 0.0011), shell);
  result = nearer(result, vec2f(bench * 0.8, WOOD));

  result.x *= BOAT_SCALE;

  // ---- Parasols, a little askew ----

  for (var i = 0; i < 2; i++) {
    var q = p - PARASOLS[i];
    let lean = 0.16 * (1.0 - 2.0 * f32(i));
    q = vec3f(q.x - lean * q.z, q.y, q.z);
    let r = length(q.xy);
    result = nearer(result, vec2f(drum(r, q.z, 0.0016, -0.03, PARASOL_HEIGHT + 0.003) * 0.95, WOOD));
    // A slice of a thin ball, its edge pulled in between the ribs.
    let ball = length(q - vec3f(0, 0, PARASOL_HEIGHT - PARASOL_BALL)) - PARASOL_BALL;
    let edge = PARASOL_HEIGHT - 0.0265 - 0.0026 * abs(sin(4.0 * atan2(q.y, q.x))) - q.z;
    result = nearer(result, vec2f(max(abs(ball) - 0.0007, edge) * 0.8, CANVAS));
  }
  return result;
}

/// Colour of the canvas: eight panels, every other one white.
fn canvas_color(p: vec3f) -> vec3f {
  let second = distance(p.xy, PARASOLS[1].xy) < distance(p.xy, PARASOLS[0].xy);
  let foot = select(PARASOLS[0], PARASOLS[1], second);
  let lean = select(0.16, -0.16, second) * (p.z - foot.z);
  let around = atan2(p.y - foot.y, p.x - foot.x - lean);
  let color = select(vec3f(0.60, 0.060, 0.045), vec3f(0.72, 0.40, 0.045), second);
  return select(color, vec3f(0.80, 0.77, 0.70), fract(around / 1.5708) < 0.5);
}

/// Distance to the buildings, or the things on the beach (x), and the material of the nearest part (y).
fn buildings(p: vec3f) -> vec2f {
  // They are far apart, and each is only looked for inside its own box.
  if (p.x > 0.8) {
    return beach_things(p);
  }
  let q = p - TOWER_FOOT;
  let r = length(q.xy);
  let z = q.z - TOWER_HEIGHT;

  // ---- Tower ----

  // The slope of the wall makes the distance a little too large, hence the factor.
  var result = vec2f(max(r - tower_radius(q.z), abs(q.z - 0.5 * TOWER_HEIGHT) - 0.5 * TOWER_HEIGHT) * 0.95, PLASTER);
  result = nearer(result, vec2f(drum(r, q.z, 0.060, -0.02, 0.012), STONE));

  // Above the wall: a flared ring, the gallery, the lantern under its dome, and a rod on a ball.
  let flare = max(r - mix(TOWER_NARROW, 0.047, smooth_ramp(-0.020, 0.0, z)), max(-0.020 - z, z)) * 0.6;
  result = nearer(result, vec2f(flare, PLASTER));
  result = nearer(result, vec2f(drum(r, z, 0.050, 0.0, 0.0055), METAL));
  result = nearer(result, vec2f(drum(r, z, 0.0255, 0.0055, 0.0140), PLASTER));
  result = nearer(result, vec2f(drum(r, z, 0.0225, 0.0140, 0.0480), GLASS));
  result = nearer(result, vec2f(drum(r, z, 0.0285, 0.0480, 0.0515), METAL));
  let dome = max((length(vec3f(q.xy, (z - 0.0515) * 1.25)) - 0.0265) * 0.8, 0.0515 - z);
  result = nearer(result, vec2f(dome, METAL));
  result = nearer(result, vec2f(length(vec2f(r, z - 0.0755)) - 0.0050, METAL));
  result = nearer(result, vec2f(drum(r, z, 0.0012, 0.0750, 0.1000), METAL));

  // Bars of the lantern and posts of the railing. Both repeat around the axis: turn the point into the nearest one.
  if (z > -0.01 && z < 0.06) {
    let angle = atan2(q.y, q.x);
    let barAngle = angle - round(angle / 0.7854) * 0.7854;
    let bar = length(vec2f(r * cos(barAngle) - 0.0228, r * sin(barAngle)));
    result = nearer(result, vec2f(drum(bar, z, 0.0014, 0.0140, 0.0480), METAL));
    let postAngle = angle - round(angle / 0.3927) * 0.3927;
    let post = length(vec2f(r * cos(postAngle) - 0.0475, r * sin(postAngle)));
    result = nearer(result, vec2f(drum(post, z, 0.0011, 0.0055, 0.0250), METAL));
    let rails = min(length(vec2f(r - 0.0475, z - 0.0250)), length(vec2f(r - 0.0475, z - 0.0155)));
    result = nearer(result, vec2f(rails - 0.0011, METAL));
  }

  // ---- Cottage ----

  let c = q - vec3f(COTTAGE, 0);
  let walls = box_distance(c - vec3f(0, 0, 0.5 * COTTAGE_WALL - 0.01), vec3f(COTTAGE_HALF, 0.5 * COTTAGE_WALL + 0.01));
  result = nearer(result, vec2f(walls, PLASTER));

  // The roof is everything below its two slopes and above the walls. The gable walls stand 4 mm further in.
  let pitch = normalize(vec2f(COTTAGE_RIDGE - COTTAGE_WALL + 0.004, COTTAGE_HALF.y + 0.006));
  let slopes = dot(vec2f(abs(c.y), c.z - COTTAGE_RIDGE), pitch);
  let gable = max(max(slopes + 0.004, 0.03 - c.z), abs(c.x) - COTTAGE_HALF.x);
  result = nearer(result, vec2f(gable, PLASTER));
  let roof = max(max(slopes, -slopes - 0.0055), max(abs(c.x) - COTTAGE_HALF.x - 0.004, COTTAGE_WALL - 0.006 - c.z));
  result = nearer(result, vec2f(roof, ROOF));
  let chimney = box_distance(c - vec3f(-0.030, 0.0, 0.074), vec3f(0.0065, 0.0065, 0.0140));
  return nearer(result, vec2f(chimney, STONE));
}

/// Follow a ray through one of the boxes to the first surface, or return `maxDistance`.
fn search_box(origin: vec3f, direction: vec3f, low: vec3f, high: vec3f, maxDistance: f32) -> f32 {
  let range = ray_box(origin, safe_inverse(direction), low, high);
  var t = max(range.x, 0.0);
  let end = min(range.y, maxDistance);
  for (var i = 0; i < 110 && t < end; i++) {
    let gap = buildings(origin + direction * t).x;
    if (gap < 0.0003) {
      return t;
    }
    t += gap * 0.9;
  }
  return maxDistance;
}

/// Distance at which a ray meets a building, or `maxDistance`.
fn tower_hit(origin: vec3f, direction: vec3f, maxDistance: f32) -> f32 {
  let tower = search_box(origin, direction, BUILDINGS_MIN, BUILDINGS_MAX, maxDistance);
  return search_box(origin, direction, BEACH_MIN, BEACH_MAX, tower);
}

/// How much of the sun gets past what stands in one of the boxes, 0 to 1. The same idea as `rock_shadow`.
fn box_shadow(p: vec3f, low: vec3f, high: vec3f) -> f32 {
  let range = ray_box(p, safe_inverse(view.sunDirection), low, high);
  var t = max(range.x, 0.003);
  var light = 1.0;
  for (var i = 0; i < 48 && t < range.y; i++) {
    let gap = buildings(p + view.sunDirection * t).x;
    light = min(light, gap * 45.0 / t);
    if (light < 0.01) {
      return 0.0;
    }
    t += clamp(gap * 0.9, 0.0015, 0.05);
  }
  return clamp(light, 0.0, 1.0);
}

/// How much of the sun gets past the buildings and the things on the beach.
fn tower_shadow(p: vec3f) -> f32 {
  return box_shadow(p, BUILDINGS_MIN - 0.02, BUILDINGS_MAX + 0.02) * box_shadow(p, BEACH_MIN, BEACH_MAX);
}

/// Whether a visible point belongs to a building or lies on something on the beach.
fn on_tower(p: vec3f) -> bool {
  let atTower = all(p > BUILDINGS_MIN) && all(p < BUILDINGS_MAX) && p.z > TOWER_FOOT.z;
  let atBeach = all(p > BEACH_MIN) && all(p < BEACH_MAX);
  return (atTower || atBeach) && buildings(p).x < 0.0008;
}

/// Light coming from a point on a building towards a ray that hits it.
fn tower_color(p: vec3f, direction: vec3f) -> vec3f {
  let q = p - TOWER_FOOT;
  let material = buildings(p).y;

  // Normal: slope of the distance, from the corners of a tetrahedron.
  let e = vec2f(1, -1) * 0.0004;
  let normal =
    normalize(
      e.xyy * buildings(p + e.xyy).x
        + e.yyx * buildings(p + e.yyx).x
        + e.yxy * buildings(p + e.yxy).x
        + e.xxx * buildings(p + e.xxx).x,
    );

  // ---- What it is made of ----

  // Weather leaves grey streaks that run down the walls.
  let streaks = 0.5 + 0.5 * noise(vec3f(q.xy * 160.0, q.z * 14.0));
  let dirt = 0.80 + 0.20 * smooth_ramp(0.1, 0.7, streaks) - 0.18 * smooth_ramp(0.035, 0.0, q.z);
  var albedo = vec3f(0.80, 0.77, 0.70) * dirt;
  var glow = vec3f(0);
  var gloss = 0.0;

  // Red bands on the tower, not on the cottage.
  let onTower = length(q.xy) < 0.062;
  let up = q.z / TOWER_HEIGHT;
  if (material == PLASTER && onTower && up < 0.98) {
    let band =
      max(
        smooth_ramp(0.27, 0.275, up) * smooth_ramp(0.475, 0.47, up),
        smooth_ramp(0.67, 0.675, up) * smooth_ramp(0.875, 0.87, up),
      );
    albedo = mix(albedo, vec3f(0.50, 0.050, 0.030) * dirt, band);
  }

  // Doors and windows are painted on. `across` runs along the wall. The tower has them on the side of the pool, one above
  // the other; the cottage on its long wall.
  if (material == PLASTER && abs(normal.z) < 0.4) {
    var across = 1.0;
    var height = 1.0;
    var isDoor = false;
    if (onTower) {
      let facing = normalize(vec2f(0.45, -0.89));
      if (dot(q.xy, facing) > 0.0) {
        across = dot(q.xy, vec2f(-facing.y, facing.x));
        isDoor = q.z < 0.05;
        let storey = round((up - 0.22) / 0.27) * 0.27 + 0.22;
        height = select(q.z - clamp(storey, 0.22, 0.76) * TOWER_HEIGHT, q.z - 0.026, isDoor);
      }
    } else if (normal.y < -0.6) {
      let x = q.x - COTTAGE.x;
      isDoor = abs(x) < 0.012;
      across = select(abs(x) - 0.030, x, isDoor);
      height = select(q.z - 0.022, q.z - 0.014, isDoor);
    }
    let half = select(vec2f(0.0050, 0.0075), vec2f(0.0065, 0.0140), isDoor);
    let frame = max(abs(across) - half.x, abs(height) - half.y);
    if (frame < 0.0014) {
      albedo = vec3f(0.30, 0.28, 0.25);
    }
    if (frame < 0.0) {
      albedo = select(vec3f(0.03), vec3f(0.10, 0.20, 0.21), isDoor);
      // Somebody is at home.
      glow = select(vec3f(1.5, 0.80, 0.28), vec3f(0), isDoor);
      gloss = 0.5;
    }
  }
  if (material == METAL) {
    albedo = select(vec3f(0.045, 0.045, 0.050), vec3f(0.34, 0.036, 0.024), q.z > TOWER_HEIGHT + 0.047);
    gloss = 0.5;
  } else if (material == GLASS) {
    // The lamp fills the lantern with light, brightest in the middle.
    albedo = vec3f(0.05);
    let middle = 1.0 - smooth_ramp(0.0, 0.022, abs(p.z - LAMP.z));
    glow = mix(vec3f(1.6, 0.9, 0.35), vec3f(9.0, 6.6, 3.6), middle * max(dot(normal, -direction), 0.0));
    gloss = 1.0;
  } else if (material == ROOF) {
    // Rows of slates.
    let slate = hash3(i32(floor(q.x * 260.0)), i32(floor(q.z * 420.0)), i32(sign(normal.y)));
    albedo = vec3f(0.150, 0.105, 0.085) * (0.65 + 0.7 * f32(slate & 255u) / 255.0);
  } else if (material == STONE) {
    albedo = vec3f(0.30, 0.265, 0.215) * (0.8 + 0.4 * noise(p * 240.0));
  }

  if (material == HULL) {
    // White planks with a blue strake below the rim, bare wood inside.
    let b = boat_place(p);
    let inside = dot(normal, vec3f(0, 0, 1)) > 0.25 || ellipsoid(b, vec3f(0.066, 0.0255, 0.026)) < -0.0012;
    let strake = b.z - 2.6 * b.x * b.x > -0.0065;
    albedo = select(vec3f(0.74, 0.72, 0.66), vec3f(0.030, 0.165, 0.300), strake) * dirt;
    albedo = select(albedo, vec3f(0.330, 0.195, 0.100), inside);
  } else if (material == WOOD) {
    albedo = vec3f(0.420, 0.270, 0.150);
  } else if (material == CANVAS) {
    albedo = canvas_color(p);
  }

  // ---- Light ----

  let sunlight = max(dot(normal, view.sunDirection), 0.0) * rock_shadow(p + normal * 0.0025);
  let open = 0.55 + 0.45 * smooth_ramp(0.0, 0.05, select(q.z, 0.04, p.x > 0.8));
  let highlight = gloss * ggx(normal, -direction, view.sunDirection, 0.22) * 0.06;
  return
    albedo * 0.52 * (ambient_light(normal) * open + view.sunColor * sunlight)
      + view.sunColor * (highlight * min(sunlight * 4.0, 1.0))
      + glow;
}

/// The plain blue behind the block, a little lighter in the middle of the picture.
fn stage_backdrop(direction: vec3f) -> vec3f {
  let middle = max(dot(direction, view.forward), 0.0);
  return
    vec3f(0.0150, 0.0680, 0.1070) * (0.80 + 0.24 * smooth_ramp(0.95, 1.0, middle)) * mix(vec3f(1), view.skyLight, 0.7);
}

/// Light of the turning lamp in the hazy air, along a ray from the eye up to `maxDistance`.
///
/// There are two beams, opposite each other. The brightest point of a thin beam on a ray is where the two come closest,
/// so that one point stands for all of it.
fn lantern_beam(direction: vec3f, maxDistance: f32) -> vec3f {
  let angle = view.time * 0.9;
  let axis = normalize(vec3f(cos(angle), sin(angle), -0.05));
  let toLamp = LAMP - view.eye;

  // Closest points of two lines: `t` along the ray, `s` along the beam.
  let parallel = dot(direction, axis);
  let across = max(1.0 - parallel * parallel, 1e-3);
  let s = (parallel * dot(toLamp, direction) - dot(toLamp, axis)) / across;
  let t = dot(toLamp + axis * s, direction);
  if (t < 0.0 || t > maxDistance) {
    return vec3f(0);
  }

  let gap = length(toLamp + axis * s - direction * t);
  let width = 0.013 + 0.075 * abs(s);
  // The light spreads out with distance, but a ray that crosses the beam sideways sees less of it than one along it.
  let strength = exp(-gap * gap / (width * width)) * exp(-1.6 * abs(s)) * smooth_ramp(0.0, 0.03, abs(s));
  return vec3f(1.0, 0.78, 0.45) * (0.050 * strength / max(sqrt(across), 0.25));
}
