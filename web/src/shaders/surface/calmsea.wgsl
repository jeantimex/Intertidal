/*
 * The sea when it is nearly calm, as a map of heights.
 *
 * A wave of two millimetres is lost among particles that stand for cells of a centimetre: they jostle by more than that
 * even at rest. So low waves are not drawn from the particles. They are a second, much simpler simulation: the wave
 * equation on a flat map, in which water flows from high places to low ones. The incoming sea drives it along the open
 * edges, the waves bend around the rocks and come back from them, and without waves it lies perfectly flat.
 *
 * The particles keep moving underneath and carry the foam. resolve.wgsl blends the two surfaces by `params.calmShare`.
 *
 * When:   every step while calmShare is above 0, in one or more substeps of `params.seaStep` seconds.
 * Input:  calmSea, solidDistance, and the waves of waves.wgsl. Output: calmSeaNext. The two swap roles afterwards.
 */

/// One value per column of the solver grid. x: height above sea level in metres; y: how fast it rises, m/s;
/// z: depth of the water that takes part, 0 for rock; w: 0 until the column has been looked at.
@group(0) @binding(1) var<storage, read> calmSea: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> calmSeaNext: array<vec4f>;
/// Signed distance to the rock at the lower corners of the cells, metres.
@group(0) @binding(3) var<storage, read> solidDistance: array<f32>;

/// Most depth that counts, in metres. A wave runs at sqrt(g * depth), here at up to 1.1 m/s. Waves as short as these do
/// not reach the bottom, and over the full depth they would run faster than real ones.
const REACH = 0.12;

/// How fast waves die down, 1/s. Without new waves the last ones are gone after a few seconds, instead of sloshing
/// between the rocks for a minute.
const DAMPING = 1.4;
const DAMPING_AT_REST = 4.0;

/// How much faster short waves die down than long ones, m²/s.
const SMOOTHING = 2.0e-4;

/// Share of the pointer's push that lifts the water, and the most it may lift it, in metres.
const STIR_SHARE = 0.25;
const STIR_LIMIT = 0.02;

/// Depth of the open water in a column, measured down from sea level.
fn open_depth(cell: vec2u) -> f32 {
  var depth = 0.0;
  let low = cell_index(vec3u(cell, 0u));
  let strides = cell_strides();
  for (var k = i32(SEA_LEVEL * params.invDx); k > 0 && depth < REACH; k--) {
    let corner = low + u32(k);
    let distance =
      solidDistance[corner]
        + solidDistance[corner + strides.x]
        + solidDistance[corner + strides.y]
        + solidDistance[corner + strides.x + strides.y];
    if (distance <= 0.0) {
      break;
    }
    depth += params.dx;
  }
  return min(depth, REACH);
}

/// Height and rate of rise of the incoming sea, as in wave_height (waves.wgsl).
fn incoming(p: vec2f) -> vec2f {
  var sea = long_wave(p);
  for (var i = 0; i < 12; i++) {
    let phase = dot(params.chopWaves[i].xy, p) + params.chopState[i].y;
    sea += params.chopState[i].x * vec2f(cos(phase), params.chopWaves[i].w * sin(phase));
  }
  return sea;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) invocation: vec3u) {
  let size = params.gridSize.xy;
  let cell = invocation.xy;
  if (any(cell >= size)) {
    return;
  }
  let index = cell.y * size.x + cell.x;
  let own = calmSea[index];

  // First visit: flat water, and find out how deep it is. The last row and column have no corners beyond them.
  if (own.w == 0.0) {
    calmSeaNext[index] = vec4f(0, 0, open_depth(min(cell, size - 2u)), 1);
    return;
  }

  let isWater = own.z > 0.0;
  var flow = 0.0; // net inflow: difference in height times the depth between two columns
  var spread = 0.0; // the same for the rate of rise, without the depth
  var around = 0.0;
  var weight = 0.0;
  for (var i = 0; i < 4; i++) {
    let step = select(vec2i(0, i * 2 - 5), vec2i(i * 2 - 1, 0), i < 2);
    // Beyond the edge the last column is repeated.
    let next = vec2u(clamp(vec2i(cell) + step, vec2i(0), vec2i(size) - 1));
    let other = calmSea[next.y * size.x + next.x];
    if (other.z > 0.0) {
      flow += (other.x - own.x) * min(own.z, other.z);
      spread += other.y - own.y;
    }
    let share = select(1.0, 8.0, other.z > 0.0);
    around += other.x * share;
    weight += share;
  }

  // Rock takes on the height of the water next to it, so that the surface meets the rock without a step.
  if (!isWater) {
    calmSeaNext[index] = vec4f(around / weight, 0, 0, 1);
    return;
  }

  let dt = params.seaStep;
  let scale = params.invDx * params.invDx;
  var rate = own.y + dt * scale * (9.81 * flow + SMOOTHING * spread);
  rate *= 1.0 - mix(DAMPING_AT_REST, DAMPING, smooth_ramp(0.0, 0.05, params.swell.z)) * dt;
  var height = own.x + dt * rate;

  let p = (vec2f(cell) + 0.5) * params.dx;

  // The pointer pushes water along: it piles up ahead and leaves a hollow behind.
  if (params.push.w > 0.0) {
    let offset = p - params.pointer.xy;
    let radius = params.pointer.w;
    let near = min(params.push.w, 1.0) * exp(-dot(offset, offset) / (radius * radius));
    let lift = STIR_SHARE * near * 2.0 * dot(params.push.xy, offset) / (radius * radius) * own.z * dt;
    height += lift * smooth_ramp(STIR_LIMIT, 0.0, abs(height));
  }

  // Along the open edges the sea is given. That also takes in waves on their way out.
  let band = wave_band(p);
  if (band > 0.0) {
    let sea = mix(vec2f(height, rate), incoming(p), wave_blend(band, dt));
    height = sea.x;
    rate = sea.y;
  }
  calmSeaNext[index] = vec4f(height, rate, own.z, 1);
}
