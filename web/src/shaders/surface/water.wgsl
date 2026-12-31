/*
 * Questions a ray can ask about the water: where does it hit, and which way does the surface face there?
 *
 * Inside the solver box the answers come from the density texture made by the surface passes. Beyond it the open sea
 * is drawn from the same wave formulas that drive the simulation (waves.wgsl), so there is no visible seam. Used by
 * waterg.wgsl for the first hit, and while shading for refracted and reflected rays. Needs `params`, `view` with its
 * helpers, and the rock's box.
 */

/// Smoothed water density, 0 air to 1 water, one texel per voxel.
@group(1) @binding(3) var surfaceTexture: texture_3d<f32>;
/// Highest (red) and lowest (green) density per block of 8³ voxels (occupancy.wgsl).
@group(1) @binding(4) var occupancyTexture: texture_3d<f32>;

/// The density at which the surface is drawn.
const WATER_LEVEL_SET = 0.36;

/// Signed field of the water: negative inside it, zero at the surface, positive in the air. Not a distance.
fn water_field(position: vec3f) -> f32 {
  return
    WATER_LEVEL_SET - textureSampleLevel(
      surfaceTexture,
      linearSampler,
      position / (vec3f(params.surfaceSize) * params.voxel),
      0.0,
    ).r;
}

/// Whether a point, seen from above, belongs to the solver box or the land around it.
/// The open sea is drawn everywhere else, also behind the rocks.
fn inside_box(position: vec2f) -> bool {
  // During startup the open sea covers the entire inlet.
  if (params.gridSize.x == 0u) {
    return false;
  }
  // A block cut out of the world has nothing beyond it, except for the sea in front.
  if (DIORAMA) {
    return position.y > WATER_FRONT;
  }
  let farCorner = ROCK_ORIGIN.xy + ROCK_SIZE.xy;
  return
    position.y > 3.0 * params.dx
      && position.x < DOMAIN.x - 3.0 * params.dx
      && position.x > ROCK_ORIGIN.x
      && position.y < farCorner.y;
}

/// The part of the solver box in which water is drawn, a few cells in from its walls: lower corner.
fn water_box_min() -> vec3f {
  return vec3f(params.dx, select(3.0 * params.dx, WATER_FRONT, DIORAMA), params.dx);
}

/// Its upper corner.
fn water_box_max() -> vec3f {
  let far = DOMAIN - vec3f(3.0, 1.0, 1.0) * params.dx;
  return vec3f(select(far.x, WATER_RIGHT, DIORAMA), far.yz);
}

/// Normal of the face on which a block is cut through the water, or zero for a point that is not on such a face.
fn cut_face(position: vec3f) -> vec3f {
  if (DIORAMA && position.y < BLOCK_FRONT + 0.0006) {
    return vec3f(0, -1, 0);
  }
  if (DIORAMA && position.y < WATER_FRONT && position.x < BLOCK_LEFT + 0.0006) {
    return vec3f(-1, 0, 0);
  }
  if (DIORAMA && position.x > WATER_RIGHT - 0.0006) {
    return vec3f(1, 0, 0);
  }
  return vec3f(0);
}

/// Follow a ray through the sea in front of the solver box, which the wave formula gives. Same rules as `water_march`.
fn outer_sea_march(origin: vec3f, direction: vec3f, minDistance: f32, maxDistance: f32, side: f32) -> f32 {
  let low = vec3f(BLOCK_LEFT, BLOCK_FRONT, 0);
  let high = vec3f(WATER_RIGHT, WATER_FRONT, SEA_LEVEL + 0.20);
  let range = ray_box(origin, safe_inverse(direction), low, high);
  var t = max(minDistance, range.x + 1e-4);
  var end = min(maxDistance, range.y - 1e-4);
  if (t >= end) {
    return maxDistance;
  }

  // Already across where the search begins: a ray that enters through a side of the block.
  let start = origin + direction * t;
  if ((start.z - sea_surface(start.xy)) * side <= 0.0) {
    return t;
  }

  // No surface lies deeper than this, so that part of the way needs no search.
  let deepest = (SEA_LEVEL - 0.15 - origin.z) / select(direction.z, 1e-6, abs(direction.z) < 1e-6);
  if (direction.z < 0.0) {
    end = min(end, deepest);
  } else {
    t = max(t, deepest);
  }
  let stepLength = (end - t) / 16.0;
  if (stepLength <= 0.0) {
    return maxDistance;
  }
  for (var i = 0; i < 16; i++) {
    t += stepLength;
    let position = origin + direction * t;
    if ((position.z - sea_surface(position.xy)) * side <= 0.0) {
      // Halve the last step six times to find the crossing.
      var near = t - stepLength;
      var far = t;
      for (var k = 0; k < 6; k++) {
        let middle = 0.5 * (near + far);
        let sample = origin + direction * middle;
        if ((sample.z - sea_surface(sample.xy)) * side <= 0.0) {
          far = middle;
        } else {
          near = middle;
        }
      }
      return far;
    }
  }
  return maxDistance;
}

/// Follow a ray until it crosses the surface of the water that belongs to the scene, see `solver_march`. In a block that
/// includes the sea in front of the solver box.
fn water_march(origin: vec3f, direction: vec3f, minDistance: f32, maxDistance: f32, side: f32) -> f32 {
  let simulated = solver_march(origin, direction, minDistance, maxDistance, side);
  if (DIORAMA) {
    return min(simulated, outer_sea_march(origin, direction, minDistance, simulated, side));
  }
  return simulated;
}

/// Follow a ray through the solver box until it crosses the surface, and return the distance of the crossing.
///
/// `side` = 1 starts in the air and looks for water, -1 starts in water and looks for the way out: it stops where
/// side * field changes to <= 0. Returns `maxDistance` when that does not happen.
fn solver_march(origin: vec3f, direction: vec3f, minDistance: f32, maxDistance: f32, side: f32) -> f32 {
  if (params.gridSize.x == 0u) {
    return maxDistance;
  }
  let inverse = safe_inverse(direction);
  let range = ray_box(origin, inverse, water_box_min(), water_box_max());
  var t = max(minDistance, range.x + 1e-4);
  let end = min(maxDistance, range.y - 1e-4);
  let blockSize = 8.0 * params.voxel;

  // The last sample before the surface: its distance (-1 = none yet) and its value.
  var previousT = -1.0;
  var previousValue = 0.0;

  for (var i = 0; i < 260 && t < end; i++) {
    let position = origin + direction * t;

    // Skip a whole block if the surface cannot be in it: jump to where the ray leaves it.
    let block = floor(position / blockSize);
    let extremes = textureLoad(occupancyTexture, vec3i(block), 0).rg;
    if ((side > 0.0 && extremes.r < WATER_LEVEL_SET) || (side < 0.0 && extremes.g > WATER_LEVEL_SET)) {
      let exits = max((block * blockSize - origin) * inverse, ((block + 1.0) * blockSize - origin) * inverse);
      t = max(min(exits.x, min(exits.y, exits.z)), t) + 1e-4;
      previousT = -1.0;
      continue;
    }

    let value = water_field(position) * side;
    if (value <= 0.0) {
      // Already across at the first sample: there is nothing to refine.
      if (previousT < 0.0) {
        return t;
      }

      // The crossing lies between the last two samples. Narrow it down four times: guess it on a straight line
      // between the two values, but stay a tenth away from both ends, or one end might never move.
      var nearT = previousT;
      var nearValue = previousValue;
      var farT = t;
      var farValue = value;
      for (var k = 0; k < 4; k++) {
        let middleT = mix(nearT, farT, clamp(nearValue / (nearValue - farValue), 0.1, 0.9));
        let middleValue = water_field(origin + direction * middleT) * side;
        if (middleValue > 0.0) {
          nearT = middleT;
          nearValue = middleValue;
        } else {
          farT = middleT;
          farValue = middleValue;
        }
      }
      return mix(nearT, farT, nearValue / (nearValue - farValue));
    }

    // Step on, by about half a voxel close to the surface and a full one further away.
    previousT = t;
    previousValue = value;
    t += params.voxel * clamp(value * 3.0, 0.45, 1.0);
  }
  return maxDistance;
}

// Let the sea run a short way under the simulation at its two open edges.
// A hard cut leaves exposed seabed whenever the two heights disagree.
fn sea_overlap(p: vec2f) -> f32 {
  return min(DOMAIN.x - p.x, p.y) - 3.0 * params.dx;
}

const OVERLAP = 0.14;

fn sea_height(p: vec2f) -> f32 {
  let h = sea_surface(p);
  if (COVE && params.gridSize.x != 0u) {
    // Sink below the search range before the inner edge of the overlap.
    let d = max(sea_overlap(p), 0.0) / OVERLAP;
    return h - 0.30 * d * d;
  }
  return h;
}

/// Slope of the short waves alone (dz/dx, dz/dy).
fn chop_slope(p: vec2f) -> vec2f {
  var slope = vec2f(0);
  for (var i = 0; i < 12; i++) {
    let wave = params.chopWaves[i].xy;
    slope -= wave * (params.chopState[i].x * sin(dot(wave, p) + params.chopState[i].y));
  }
  return slope;
}

// Use the wave slope, not the submerged skirt, for reflections.
fn sea_normal(p: vec2f) -> vec3f {
  let h = 0.004;
  let height = sea_surface(p);
  var up = vec3f(height - sea_surface(p + vec2f(h, 0)), height - sea_surface(p + vec2f(0, h)), h);
  if (DIORAMA) {
    // Endless straight waves interlock into a visible weave on so wide a sea. Light them as if they were bent, except next
    // to the simulated water.
    let bend = 0.13 * smooth_ramp(WATER_FRONT, WATER_FRONT - 0.30, p.y);
    let bent = p + bend * vec2f(noise(vec3f(p * 2.9, 2.3)), noise(vec3f(p * 2.9, 7.7)));
    up -= vec3f(chop_slope(bent) - chop_slope(p), 0.0) * h;
  }
  return normalize(up);
}

/// Normal of the water surface at a point on it, pointing into the air.
fn water_normal(position: vec3f) -> vec3f {
  if (!inside_box(position.xy)) {
    return sea_normal(position.xy);
  }

  // Solver box: gradient of the field from the four corners of a tetrahedron, which takes four samples instead of
  // six. Two sizes are added: the narrow one keeps detail, the wide one smooths out the voxel grid.
  let corner = vec2f(1, -1);
  var gradient = vec3f(0);
  for (var i = 0; i < 2; i++) {
    let h = params.voxel * select(2.6, 1.3, i == 0);
    gradient +=
      corner.xyy * water_field(position + corner.xyy * h)
        + corner.yyx * water_field(position + corner.yyx * h)
        + corner.yxy * water_field(position + corner.yxy * h)
        + corner.xxx * water_field(position + corner.xxx * h);
  }

  // The tiny upward part avoids dividing by zero where the field is flat.
  return normalize(gradient + vec3f(0, 0, 1e-6));
}

/// Distance at which a ray hits the open sea outside the solver box, or `maxDistance` if it does not.
fn open_sea_hit(origin: vec3f, direction: vec3f, maxDistance: f32) -> f32 {
  // Looking up or along the horizon. The horizon itself is hidden by haze.
  if (DIORAMA || direction.z > -0.01) {
    return maxDistance;
  }

  // Only the slice from 16 cm above to 12 cm below the mean level is searched. Waves are taken to stay within it.
  var t = max((SEA_LEVEL + 0.16 - origin.z) / direction.z, 0.0);
  let end = min((SEA_LEVEL - 0.12 - origin.z) / direction.z, maxDistance);
  let stepLength = (end - t) / 14.0;
  if (stepLength <= 0.0) {
    return maxDistance;
  }

  // Skip the wave search when the entire segment lies inside the solver beyond the overlap,
  // including the step back for a crossing at the very first sample.
  // Pad by 0.1 mm for rounding as the loop adds stepLength up to 14 times.
  let first = origin.xy + direction.xy * (t - stepLength);
  let last = origin.xy + direction.xy * end;
  let pad = select(0.0, OVERLAP, COVE) + 0.0001;
  if (inside_box(min(first, last) - pad) && inside_box(max(first, last) + pad)) {
    return maxDistance;
  }

  for (var i = 0; i < 15; i++) {
    let position = origin + direction * t;
    if (position.z < sea_height(position.xy)) {
      // Below the surface for the first time: halve the last step five times to find the crossing.
      var low = t - stepLength;
      var high = t;
      for (var k = 0; k < 5; k++) {
        let middle = 0.5 * (low + high);
        let sample = origin + direction * middle;
        if (sample.z < sea_height(sample.xy)) {
          high = middle;
        } else {
          low = middle;
        }
      }

      // Where the solver has real water the formula does not count.
      let hit = origin.xy + direction.xy * high;
      let covered = inside_box(hit) && (!COVE || sea_overlap(hit) >= OVERLAP);
      return select(high, maxDistance, covered);
    }
    t += stepLength;
  }
  return maxDistance;
}
