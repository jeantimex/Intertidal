/*
 * Waves that run back out to sea from the beach of the miniature.
 *
 * waves.wgsl only knows what comes in. When a breaker has emptied or filled the bay, the water inside the solver box stands
 * lower or higher than that, and at the edge of the box there would be a step. backwash.wgsl measures the difference along a line
 * near that edge in every step and remembers it for a while. Out at sea the difference of a moment ago is what has travelled there
 * since. The edge of the simulation is held to the same height, so waves leave the box instead of bouncing back.
 *
 * Scenes without this use noutgoing.wgsl. Needs waves.wgsl.
 */

/// Remembered differences in height, metres: one row of `gridSize.x` values per step, used in a circle.
@group(0) @binding(15) var<storage, read> outgoing: array<f32>;

/// Number of rows.
const OUTGOING_ROWS = 256u;
/// Where the difference is measured, metres from the front of the solver box.
const OUTGOING_LINE = 0.20;

fn outgoing_height(p: vec2f) -> f32 {
  // Further in, the difference on the line itself counts. Falling to 0 there would leave a step in the water.
  let away = max(OUTGOING_LINE - p.y, 0.0);
  if (params.gridSize.x == 0u) {
    return 0.0;
  }
  let waveSpeed = sqrt(9.81 * WAVE_DEPTH);
  // The row of the current step may not be written yet.
  let age = min(away / (waveSpeed * params.dt) + 1.0, f32(OUTGOING_ROWS - 3u));
  let x = clamp(p.x * params.invDx - 0.5, 0.0, f32(params.gridSize.x) - 1.01);
  if (f32(params.stepIndex) < age + 2.0) {
    return 0.0;
  }
  let first = params.stepIndex - u32(age);
  let row0 = (first % OUTGOING_ROWS) * params.gridSize.x + u32(x);
  let row1 = ((first - 1u) % OUTGOING_ROWS) * params.gridSize.x + u32(x);
  let now = mix(outgoing[row0], outgoing[row0 + 1u], fract(x));
  let before = mix(outgoing[row1], outgoing[row1 + 1u], fract(x));
  // They spread out and calm down on their way.
  return mix(now, before, fract(age)) * exp(-away / 0.9);
}

/// Height of the sea at p: what comes in and what runs out.
fn sea_surface(p: vec2f) -> f32 {
  return wave_height(p) + outgoing_height(p);
}

/// Velocity of the water at p. Outgoing waves push the other way.
fn sea_velocity(p: vec3f) -> vec3f {
  let height = outgoing_height(p.xy);
  let speed = sqrt(9.81 * WAVE_DEPTH) * height / (WAVE_DEPTH + max(height, -0.1));
  return wave_velocity(p) - vec3f(0.0, speed, 0.0);
}
