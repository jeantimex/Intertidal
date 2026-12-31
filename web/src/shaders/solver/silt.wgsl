/*
 * Sand that the waves stir up: how much of it floats in the water, as a density on the coarse grid of volume.wgsl.
 *
 * Fast water tears grains from the bed. They travel with the flow, are mixed by its turbulence, sink at a steady speed and
 * come to rest where the water is calm. This is the usual model of sediment transport, with one size of grain.
 *
 * When:   every step in scenes with a beach, after the whitewater and before volume.wgsl.
 * Input:  silt, gridVelocity, solidDistance, fillLevels. Output: siltNext. The two swap roles afterwards.
 * Needs solid.wgsl, gather.wgsl and a file with `sand_height`. Numbers without an explanation were tuned by eye.
 */

/// Density of the floating sand per volume cell, 0 clear to 1 as thick as it gets.
@group(0) @binding(1) var<storage, read> silt: array<f32>;
@group(0) @binding(2) var<storage, read_write> siltNext: array<f32>;
/// Velocity on the lower faces of the solver cells, and which of them can be trusted (project.wgsl).
@group(0) @binding(3) var<storage, read> gridVelocity: array<vec4f>;
/// Signed distance to rock and sand at the lower corners of the solver cells, metres.
@group(0) @binding(4) var<storage, read> solidDistance: array<f32>;
/// Smoothed share of each solver cell that is water.
@group(0) @binding(5) var<storage, read> fillLevels: array<f32>;

/// Speed at which grains sink, m/s. Fine sand.
const SINKING = 0.045;

/// Speed of the water near the bed at which grains begin to lift, and at which the most of them do, m/s.
const LIFT_SPEED = vec2f(0.35, 1.30);

/// How fast the water fills with sand then, 1/s.
const LIFT_RATE = 9.0;

fn volume_index(cell: vec3u) -> u32 {
  return (cell.y * params.volumeSize.x + cell.x) * params.volumeSize.z + cell.z;
}

/// Density at a point, between the middles of the cells.
fn silt_at(p: vec3f) -> f32 {
  let place = clamp(p * 0.5 * params.invDx - 0.5, vec3f(0), vec3f(params.volumeSize) - 1.01);
  let base = vec3u(place);
  let i = volume_index(base);
  let right = params.volumeSize.z;
  let back = params.volumeSize.x * params.volumeSize.z;
  return
    trilinear(
      vec4f(silt[i], silt[i + right], silt[i + back], silt[i + back + right]),
      vec4f(silt[i + 1u], silt[i + right + 1u], silt[i + back + 1u], silt[i + back + right + 1u]),
      place - vec3f(base),
    );
}

@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) cell: vec3u) {
  if (any(cell >= params.volumeSize)) {
    return;
  }
  let index = volume_index(cell);
  let p = (vec3f(cell) + 0.5) * 2.0 * params.dx;
  let toBed = sample_solid(p);

  // Inside the ground, take over what floats above it. The renderer reads between cells, and would find clear water there.
  if (toBed < 0.0) {
    siltNext[index] = select(0.0, silt[index + 1u], toBed > -4.0 * params.dx && cell.z + 1u < params.volumeSize.z);
    return;
  }
  let solverCell = min(vec3u(p * params.invDx), params.gridSize - 1u);
  if (fillLevels[cell_index(solverCell)] < 0.15) {
    siltNext[index] = 0.0;
    return;
  }

  // Eddies smaller than the grid tumble the sand about, the more the faster the water.
  let flow = sample_velocity(p, vec3f(0));
  let speed = length(flow);
  let q = vec3f(p * 22.0) + vec3f(0, 0, params.time * 2.0);
  let eddy = vec3f(noise(q), noise(q + 31.0), noise(q + 67.0)) * 0.45 * speed;
  let before = p - (flow + eddy - vec3f(0, 0, SINKING)) * params.dt;
  var density = silt_at(before);

  // Near the bed: what sinks to it stays there, and what the water tears loose comes up in puffs.
  let isAboveSand = p.z - sand_height(p.xy) < 5.0 * params.dx;
  if (toBed < 3.0 * params.dx) {
    density *= exp(-params.dt * SINKING / (2.0 * params.dx) * smooth_ramp(LIFT_SPEED.x, 0.0, speed));
    if (isAboveSand) {
      let puff = 0.35 + 0.65 * smooth_ramp(-0.25, 0.35, noise(vec3f(p.xy * 11.0, params.time * 1.3)));
      density += (1.0 - density) * LIFT_RATE * params.dt * puff * smooth_ramp(LIFT_SPEED.x, LIFT_SPEED.y, speed);
    }
  }
  siltNext[index] = clamp(density * exp(-0.30 * params.dt), 0.0, 1.0);
}
