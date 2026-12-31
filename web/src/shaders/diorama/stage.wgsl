/*
 * What only the miniature draws: the lighthouse with its cottage, the things on the beach, the table it stands on, the light of the
 * room, and the turning lamp.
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
const VARNISH = 9.0;

// ---- The room -------------------------------------------------------------------------------------------------------

/// Light of the room by direction, with blurred copies for rough surfaces (room.ts). Its average is 1.
@group(1) @binding(6) var roomTexture: texture_2d<f32>;
@group(1) @binding(7) var roomSampler: sampler;

/// How bright the room is next to the sun.
const ROOM_LIGHT = 0.46;
/// Where the window is in the picture, in radians. The room is turned so that the window lies on the side of the sun.
const WINDOW = 0.83;

/// The table: its middle and half its size seen from above, how round its corners are and how thick it is. Its top is at 0.
const TABLE_CENTER = vec2f(1.0, 0.25);
const TABLE_HALF = vec2f(5.4, 3.9);
const TABLE_CORNER = 0.35;
const TABLE_THICK = 0.22;

/// Angle of a direction around the vertical, in the picture of the room.
fn room_angle(d: vec2f) -> f32 {
  return atan2(d.x, d.y) - atan2(view.sunDirection.x, view.sunDirection.y) + WINDOW;
}

/// What a surface of some roughness, 0 to 1, reflects of the room when it mirrors the direction d.
fn room_light(d: vec3f, roughness: f32) -> vec3f {
  let place = vec2f(room_angle(d.xy + 1e-6) / 6.2832 + 0.5, clamp(acos(clamp(d.z, -1.0, 1.0)) / 3.1416, 0.01, 0.99));
  return textureSampleLevel(roomTexture, roomSampler, place, 7.0 * roughness).rgb * ROOM_LIGHT * view.skyLight;
}

/// What water mirrors in direction d. The window is dimmed, or every ripple would flash.
fn surroundings(d: vec3f) -> vec3f {
  return min(room_light(d, 0.36), vec3f(1.6));
}

/// Light that reaches a surface with normal n from the whole room, without the sun: the picture of the room averaged over half a
/// sphere, for six directions, and blended between them. Half of its yellow tint is taken out, as a camera would do.
fn fill_light(n: vec3f) -> vec3f {
  let angle = room_angle(n.xy + 1e-6);
  let d = vec3f(vec2f(sin(angle), cos(angle)) * length(n.xy), n.z);
  let share = d * d;
  return
    (share.x * select(vec3f(0.53, 0.47, 0.41), vec3f(1.93, 1.90, 1.92), d.x > 0.0)
      + share.y * select(vec3f(0.76, 0.69, 0.61), vec3f(1.24, 1.23, 1.27), d.y > 0.0)
      + share.z * select(vec3f(0.42, 0.36, 0.30), vec3f(0.98, 0.91, 0.87), d.z > 0.0))
      * ROOM_LIGHT
      * view.skyLight;
}

/// Light coming from a surface towards the viewer v, by the usual rules of physically based shading: part of it is scattered
/// and takes on the colour, part is mirrored, more at a flat angle, and blurred by the roughness. Metal only mirrors.
/// sun: share of the sun that gets here. open: share of the room that is not hidden.
fn lit_surface(n: vec3f, v: vec3f, albedo: vec3f, roughness: f32, metal: f32, sun: vec3f, open: f32) -> vec3f {
  let facing = max(dot(n, v), 0.02);
  let base = mix(vec3f(0.04), albedo, metal);
  let grazing = pow(1.0 - facing, 5.0);
  // Rough surfaces hide their grazing reflection from themselves.
  let mirrored = base + (max(vec3f(1.0 - roughness), base) - base) * grazing;
  let halfway = pow(1.0 - max(dot(v, normalize(v + view.sunDirection)), 0.0), 5.0);
  let glint = (base + (1.0 - base) * halfway) * ggx(n, v, view.sunDirection, max(roughness * roughness, 0.03));

  let sunlight = view.sunColor * sun;
  let scattered =
    albedo * (1.0 - metal) * 0.52 * (fill_light(n) * open + sunlight * max(dot(n, view.sunDirection), 0.0));
  return
    scattered
      + min(sunlight * glint * 1.6, vec3f(9))
      + mirrored * min(room_light(reflect(-v, n), roughness), vec3f(1.8)) * open;
}

/// How far a point lies outside the edge of the table, seen from above. Negative on the table.
fn table_edge(p: vec2f) -> f32 {
  let q = abs(p - TABLE_CENTER) - TABLE_HALF + TABLE_CORNER;
  return length(max(q, vec2f(0))) + min(max(q.x, q.y), 0.0) - TABLE_CORNER;
}

/// Distance at which a ray meets the table, or 1e4.
fn table_hit(origin: vec3f, direction: vec3f) -> f32 {
  if (direction.z > -1e-3) {
    return 1e4;
  }
  let top = -origin.z / direction.z;
  if (table_edge(origin.xy + direction.xy * top) < 0.0) {
    return top;
  }
  // Past the edge of the top: walk down along the rim.
  var t = top;
  let end = top - TABLE_THICK / direction.z;
  for (var i = 0; i < 24 && t < end; i++) {
    let gap = table_edge(origin.xy + direction.xy * t);
    if (gap < 0.002) {
      return t;
    }
    t += gap / max(length(direction.xy), 0.05);
  }
  return 1e4;
}

// ---- Buildings and things on the beach ------------------------------------------------------------------------------

/// Things left on the beach: a rowing boat and two parasols. A box around all of them.
const BEACH_MIN = vec3f(1.33, 1.56, 0.40);
const BEACH_MAX = vec3f(1.90, 1.73, 0.64);

/// Middle of the boat at the height of its rim, 3 cm above the sand so that the keel sinks in a little, and the direction of its
/// bow. The heights here and below follow `sand_height` in sandbar.wgsl: change them when the beach changes.
const BOAT = vec3f(1.44, 1.655, 0.498);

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

/// The hull of the boat at a point in its frame. x: distance to its outer skin; y: which plank, 0 at the rim to 5 at the keel;
/// z: height above the rim, which rises towards the bow.
fn hull(b: vec3f) -> vec3f {
  let x = clamp(b.x, -0.0620, 0.0650);
  let u = x / 0.066;
  let bow = max(u, 0.0);
  // Half its width: a broad stern and a pointed bow.
  let wide = 0.0262 * (1.0 - select(0.26 * u * u, pow(bow, 2.6), u > 0.0)) + 0.0004;
  let rim = 0.001 + 1.9 * x * x;
  let deep = rim + 0.0235 - 0.022 * pow(bow, 6.0);

  // The cross-section is a rounded box, an ellipse with a higher power.
  let e = vec2f(abs(b.y) / wide, max(rim - b.z, 0.0) / deep);
  let sum = pow(e, vec2f(2.4));
  let size = pow(sum.x + sum.y + 1e-6, 1.0 / 2.4);
  let slope = length(pow(e / size + 1e-4, vec2f(1.4)) / vec2f(wide, deep));
  let plank = atan2(e.y, e.x) * (5.0 / 1.5708);
  // Each plank laps over the one below it.
  let skin = (size - 1.0) / slope - 0.0008 * fract(min(plank, 4.99));
  let along = b.x - x;
  return vec3f(select(skin, length(vec2f(max(skin, 0.0), along)), along != 0.0), plank, b.z - rim);
}

/// The rowing boat, in its own frame.
fn rowing_boat(b: vec3f) -> vec2f {
  let h = hull(b);
  let stern = -(b.x + 0.0615);
  let outside = max(h.x, stern);
  let inside = max(h.x + 0.0026, stern + 0.0024);
  var result = vec2f(max(max(outside, -inside), h.z), HULL);

  // Ribs along the inside.
  let rib = abs(b.x - round(b.x / 0.0115) * 0.0115) - 0.0008;
  result = nearer(result, vec2f(max(max(rib, max(h.x + 0.0020, -h.x - 0.0040)), max(h.z + 0.0025, stern)), WOOD));

  // Rail on top of the rim, and the keel below.
  let rail = max(abs(max(h.x, stern) + 0.0008) - 0.0021, abs(h.z) - 0.0012);
  result = nearer(result, vec2f(rail, VARNISH));
  let keel = max(max(abs(b.y) - 0.0011, max(h.x - 0.0020, -h.x - 0.0010)), max(stern, h.z));
  result = nearer(result, vec2f(keel, VARNISH));

  // Three benches.
  let nearest = b.x + 0.002 - clamp(round((b.x + 0.002) / 0.030), -1.0, 1.0) * 0.030;
  let bench = max(max(abs(nearest) - 0.0046, abs(b.z + 0.0060) - 0.0010), h.x + 0.0018);
  result = nearer(result, vec2f(bench, VARNISH));

  // Two oars that lie across them.
  let oar = vec3f(b.x, abs(b.y) - 0.0085 + 0.05 * b.x, b.z + 0.0037);
  let shaft = length(vec3f(oar.x - clamp(oar.x, -0.044, 0.028), oar.yz)) - 0.0011;
  let blade = box_distance(oar - vec3f(0.034, 0, 0), vec3f(0.0085, 0.0030, 0.0004)) - 0.0004;
  return nearer(result, vec2f(min(shaft, blade), WOOD));
}

/// A parasol whose pole stands on the origin.
fn parasol(p: vec3f) -> vec2f {
  let r = length(p.xy);
  let height = PARASOL_HEIGHT;
  var result = vec2f(drum(r, p.z, 0.0016, -0.03, height), WOOD);
  result = nearer(result, vec2f(drum(r, p.z, 0.0023, 0.0300, 0.0355), METAL));
  result = nearer(result, vec2f(length(p - vec3f(0, 0, height + 0.0030)) - 0.0026, WOOD));

  // Angle from the nearest of eight ribs, 1 half way to the next. Between them the canvas sags.
  let around = atan2(p.y, p.x);
  let fromRib = 2.0 * abs(fract(around / 0.7854) - 0.5);
  let between = 1.0 - pow(1.0 - fromRib, 2.0);
  let taut = min(r / 0.0519, 1.0);
  let sag = 0.0042 * between * taut * taut;
  let seam = 0.0004 * smooth_ramp(0.05, 0.0, fromRib * taut);
  let edge = height - 0.0265;
  let ball = length(p - vec3f(0, 0, height - PARASOL_BALL)) - PARASOL_BALL + sag;
  result = nearer(result, vec2f(max(abs(ball) - 0.0005 - seam, edge - p.z) * 0.8, CANVAS));

  // A scalloped strip hangs down from the edge.
  let scallop = 0.0050 + 0.0024 * abs(sin(around * 12.0));
  let strip = max(abs(r - 0.0517 + sag) - 0.0004, max(p.z - edge, edge - scallop - p.z));
  result = nearer(result, vec2f(strip * 0.7, CANVAS));

  // Thin rods from the pole hold the ribs up. Folding the angle draws all eight at once.
  let turn = (round(around / 0.7854) * 0.7854) - around;
  let q = vec3f(r * cos(turn), r * sin(turn), p.z);
  let low = vec3f(0.0015, 0, height - 0.036);
  let rod = vec3f(0.0310, 0, 0.0235);
  let t = clamp(dot(q - low, rod) / dot(rod, rod), 0.0, 1.0);
  return nearer(result, vec2f(length(q - low - rod * t) - 0.0006, METAL));
}

/// The same as `buildings`, for the things on the beach.
fn beach_things(p: vec3f) -> vec2f {
  var boat = rowing_boat(boat_place(p));
  boat.x *= 0.62 * BOAT_SCALE;

  // The parasols stand a little askew.
  let second = p.x > 0.5 * (PARASOLS[0].x + PARASOLS[1].x);
  var q = p - select(PARASOLS[0], PARASOLS[1], second);
  q.x -= select(0.16, -0.16, second) * q.z;
  return nearer(boat, parasol(q) * vec2f(0.92, 1.0));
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
  for (var i = 0; i < 72 && t < range.y; i++) {
    let gap = buildings(p + view.sunDirection * t).x;
    light = min(light, max(gap - 0.0004, 0.0) * 45.0 / t);
    if (light < 0.01) {
      return 0.0;
    }
    t += clamp(gap * 0.9, 0.0007, 0.05);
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

/// Light coming from a point on a building towards a ray that hits it. Alpha: how much light it scatters back.
fn tower_color(p: vec3f, direction: vec3f) -> vec4f {
  let q = p - TOWER_FOOT;
  let material = buildings(p).y;
  let onBeach = p.x > 0.8;

  // Normal: slope of the distance, from the corners of a tetrahedron. Then a few steps outwards, to see how much of the room other
  // parts hide. All in one loop, because the compiler copies `buildings` to every place that calls it.
  let corners = array(vec3f(1, -1, -1), vec3f(-1, -1, 1), vec3f(-1, 1, -1), vec3f(1, 1, 1));
  var normal = vec3f(0);
  var hidden = 0.0;
  for (var i = 0; i < 8; i++) {
    if (i == 4) {
      normal = normalize(normal);
    }
    let reach = 0.0012 * f32((i - 3) * (i - 3));
    let gap = buildings(p + select(normal * reach, corners[i & 3] * 0.0003, i < 4)).x;
    if (i < 4) {
      normal += corners[i] * gap;
    } else {
      hidden += max(reach - gap * 1.3, 0.0) / reach;
    }
  }
  let ground = select(1.0, clamp(rock_distance(p + normal * 0.02) / 0.02, 0.0, 1.0), onBeach);
  let open = clamp(1.0 - 0.22 * hidden, 0.12, 1.0) * mix(0.45, 1.0, ground);

  // ---- What it is made of ----

  // Weather leaves grey streaks that run down the walls.
  let streaks = 0.5 + 0.5 * noise(vec3f(q.xy * 160.0, q.z * 14.0));
  let dirt = 0.80 + 0.20 * smooth_ramp(0.1, 0.7, streaks) - 0.18 * smooth_ramp(0.035, 0.0, q.z);
  var albedo = vec3f(0.80, 0.77, 0.70) * dirt;
  var glow = vec3f(0);
  var roughness = 0.85;
  var metal = 0.0;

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
      roughness = select(0.12, 0.45, isDoor);
    }
  }
  if (material == METAL) {
    albedo = select(vec3f(0.045, 0.045, 0.050), vec3f(0.34, 0.036, 0.024), q.z > TOWER_HEIGHT + 0.047);
    roughness = 0.38;
    if (onBeach) {
      // Bare aluminium.
      albedo = vec3f(0.62, 0.63, 0.65);
      roughness = 0.35;
      metal = 1.0;
    }
  } else if (material == GLASS) {
    // The lamp fills the lantern with light, brightest in the middle.
    albedo = vec3f(0.05);
    let middle = 1.0 - smooth_ramp(0.0, 0.022, abs(p.z - LAMP.z));
    glow = mix(vec3f(1.6, 0.9, 0.35), vec3f(9.0, 6.6, 3.6), middle * max(dot(normal, -direction), 0.0));
    roughness = 0.08;
  } else if (material == ROOF) {
    // Rows of slates.
    let slate = hash3(i32(floor(q.x * 260.0)), i32(floor(q.z * 420.0)), i32(sign(normal.y)));
    albedo = vec3f(0.150, 0.105, 0.085) * (0.65 + 0.7 * f32(slate & 255u) / 255.0);
  } else if (material == STONE) {
    albedo = vec3f(0.30, 0.265, 0.215) * (0.8 + 0.4 * noise(p * 240.0));
  }

  if (onBeach) {
    let b = boat_place(p);
    let onBoat = p.x < 0.5 * (BOAT.x + 0.092 + PARASOLS[0].x - 0.052);
    // Relief finer than a pixel would only sparkle.
    let fine = smooth_ramp(0.0016, 0.0005, view.pixelSize * distance(p, view.eye));

    // Grain of wood: long streaks along the boat, or up the pole.
    let grainPlace = select(p.xyz * vec3f(420, 420, 30), b * vec3f(28, 420, 420), onBoat);
    let grain = noise(grainPlace) + 0.5 * noise(grainPlace * 2.3 + 5.0);
    let wood = mix(vec3f(0.225, 0.120, 0.056), vec3f(0.430, 0.265, 0.140), smooth_ramp(-0.5, 0.5, grain));
    var bump = 0.10 * grain * fine;

    if (material == HULL) {
      let h = hull(b);
      if (h.x > -0.0011) {
        // Oil paint on planks: a blue one at the top, white ones, and red lead against weed at the bottom.
        let wear = noise(b * vec3f(90, 260, 260)) + 0.6 * noise(b * vec3f(300, 700, 700));
        let plank = h.y + 0.05 * wear;
        albedo = select(vec3f(0.74, 0.72, 0.65), vec3f(0.022, 0.115, 0.215), plank < 1.0);
        albedo = select(albedo, vec3f(0.270, 0.052, 0.030), plank > 3.55);
        roughness = 0.34 + 0.10 * wear;
        // It has chipped along the laps of the planks and where the boat is dragged over the sand.
        let lap = smooth_ramp(0.72, 1.0, fract(h.y));
        let chipped = smooth_ramp(0.52, 0.66, wear * 0.8 + 0.26 * lap + 0.10 * h.y);
        albedo = mix(albedo, wood * 0.75, chipped);
        roughness = mix(roughness, 0.80, chipped);
        // Dirt in the seams, dry sand further down.
        albedo *= 1.0 - 0.45 * smooth_ramp(0.10, 0.0, fract(h.y)) * f32(h.y > 0.5);
        let dust = smooth_ramp(3.0, 5.0, h.y + 1.6 * wear);
        albedo = mix(albedo, vec3f(0.56, 0.50, 0.41), 0.45 * dust);
        roughness = mix(roughness, 0.9, dust);
      } else {
        // Bare wood inside, darker and greyer at the bottom, where water collects.
        albedo = wood * mix(0.85, 0.50, smooth_ramp(2.0, 4.5, h.y));
        roughness = 0.72;
      }
    } else if (material == VARNISH) {
      albedo = wood * vec3f(0.95, 0.78, 0.58);
      roughness = 0.26 + 0.12 * abs(grain);
      bump *= 0.4;
    } else if (material == WOOD) {
      albedo = wood * 1.15;
      roughness = 0.58;
    } else if (material == CANVAS) {
      // Woven cotton: matt, faded a little by the sun, with a darker line of stitches along each seam.
      let foot = select(PARASOLS[0], PARASOLS[1], p.x > 0.5 * (PARASOLS[0].x + PARASOLS[1].x));
      let lean = select(0.16, -0.16, foot.x == PARASOLS[1].x) * (p.z - foot.z);
      let offset = p.xy - foot.xy - vec2f(lean, 0.0);
      let fromSeam = (0.5 - abs(fract(atan2(offset.y, offset.x) / 0.7854) - 0.5)) * 0.7854 * length(offset);
      let faded = noise(p * 45.0) + 0.5 * noise(p * 140.0);
      albedo = canvas_color(p) * (0.92 + 0.13 * faded) * mix(0.62, 1.0, smooth_ramp(0.0004, 0.0013, fromSeam));
      roughness = 0.92;
      let threads = noise(p * 900.0) + 0.7 * noise(p * vec3f(2400, 500, 2400)) + 0.7 * noise(p * vec3f(500, 2400, 900));
      albedo *= 1.0 + 0.12 * threads * fine;
      bump = 0.16 * threads * fine;
    }

    // Tilt the normal by the relief. A cheap stand-in for its slope: two more noises.
    normal = normalize(normal + bump * vec3f(noise(p * 700.0), noise(p * 700.0 + 20.0), noise(p * 700.0 + 40.0)) * 1.6);
  }

  // ---- Light ----

  // Canvas is thin. Its shadow test starts past it, and the light that falls on the far side shines through.
  let start = select(p + normal * 0.0025, p + view.sunDirection * 0.0055, material == CANVAS);
  let sun = vec3f(rock_shadow(start));
  // Lamps look brighter in the dark, as the eye opens up.
  var color = lit_surface(normal, -direction, albedo, roughness, metal, sun, open) + glow * (1.0 + 0.6 * view.night);
  color += albedo * 0.52 * window_light(p, normal);
  if (material == CANVAS) {
    color += albedo * albedo * view.sunColor * sun * (0.34 * max(-dot(normal, view.sunDirection), 0.0));
    color += albedo * albedo * fill_light(-normal) * 0.12;
  }
  return vec4f(color, 0.52 * dot(albedo, vec3f(0.3, 0.6, 0.1)) * open);
}

/// Direction of one of the two beams of the turning lamp. The other points the opposite way.
fn beam_axis() -> vec3f {
  let angle = view.time * 0.9;
  return normalize(vec3f(cos(angle), sin(angle), -0.05));
}

/// Light of the turning lamp in the hazy air, along a ray from the eye up to `maxDistance`.
///
/// There are two beams, opposite each other. The brightest point of a thin beam on a ray is where the two come closest,
/// so that one point stands for all of it.
fn lantern_beam(direction: vec3f, maxDistance: f32) -> vec3f {
  let axis = beam_axis();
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
  let width = 0.013 + mix(0.075, 0.055, view.night) * abs(s);
  // The light spreads out with distance, but a ray that crosses the beam sideways sees less of it than one along it.
  let fade = exp(-mix(1.6, 0.75, view.night) * abs(s));
  let strength = exp(-gap * gap / (width * width)) * fade * smooth_ramp(0.0, 0.03, abs(s));
  return vec3f(1.0, 0.78, 0.45) * (mix(0.050, 0.12, view.night) * strength / max(sqrt(across), 0.25));
}

/// Light of the turning lamp on a surface at p with normal n, at night. By day it is lost in the light of the room.
///
/// The lens throws two narrow beams, but some of the light spills down from them, as a bright strip that sweeps over sea and land.
fn lantern_light(p: vec3f, n: vec3f) -> vec3f {
  let away = p - LAMP;
  let distance = length(away);
  if (view.night <= 0.0 || distance < 0.06) {
    return vec3f(0);
  }
  let axis = beam_axis();
  let ground = length(away.xy);
  let sideways = abs(away.x * axis.y - away.y * axis.x) / length(axis.xy);
  let width = 0.020 + 0.115 * ground;
  let beam = exp(-sideways * sideways / (width * width)) * smooth_ramp(0.03, 0.16, ground);
  let facing = clamp(0.12 - 0.88 * dot(n, away) / distance, 0.0, 1.0);
  // Falls off with distance, but less than it should, as eyes adapt.
  let strength = view.night * facing * beam * 2.3 / (0.35 + distance * distance);
  if (strength < 0.004) {
    return vec3f(0);
  }

  // Shadow of the rocks. The march ends short of the lantern, or the tower would hide its own light.
  let start = p + n * 0.012;
  let toLamp = LAMP - start;
  let reach = length(toLamp);
  let range = ray_box(start, safe_inverse(toLamp / reach), ROCK_ORIGIN + 0.004, ROCK_ORIGIN + ROCK_SIZE - 0.004);
  var t = max(range.x, 0.004);
  let end = min(range.y, reach - 0.05);
  var lit = 1.0;
  for (var i = 0; i < 40 && t < end; i++) {
    let gap = rock_distance(start + toLamp / reach * t);
    lit = min(lit, 0.5 + gap * 30.0 / max(t, 0.05));
    if (lit <= 0.0) {
      return vec3f(0);
    }
    t += clamp(gap * 0.85, 0.005, 0.15);
  }
  return vec3f(1.0, 0.74, 0.42) * (strength * lit);
}

/// Steady lamplight around the lighthouse at night: from the windows and the door of the cottage.
fn window_light(p: vec3f, n: vec3f) -> vec3f {
  let toWindow = TOWER_FOOT + vec3f(0.02, -0.09, 0.055) - p;
  let square = dot(toWindow, toWindow);
  return
    vec3f(1.0, 0.56, 0.22) * (view.night
      * 0.0052
      * clamp(0.35 + 0.65 * dot(n, toWindow) / sqrt(square + 1e-6), 0.0, 1.0)
      / (square + 0.004));
}
