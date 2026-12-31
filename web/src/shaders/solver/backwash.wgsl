/*
 * Measures how much higher or lower the water stands near the front of the solver box than the incoming waves say, and
 * remembers it. See outgoing.wgsl.
 *
 * When:   every step, after the fill levels are known. One invocation per column of cells along x.
 * Input:  fillLevels, solidDistance. Output: one row of `outgoing`.
 */

/// Fill level of each cell, 0 air to 1 full.
@group(0) @binding(1) var<storage, read> fillLevels: array<f32>;
/// Signed distance to the rock, metres.
@group(0) @binding(2) var<storage, read> solidDistance: array<f32>;
/// Output, and the row of the step before.
@group(0) @binding(3) var<storage, read_write> outgoing: array<f32>;

// Same as in outgoing.wgsl.
const OUTGOING_ROWS = 256u;
const OUTGOING_LINE = 0.20;

/// Height of the water in one column minus that of the incoming waves. y: 1 if the column counts, 0 if there is rock.
fn difference(x: u32) -> vec2f {
  let p = vec2f((f32(x) + 0.5) * params.dx, OUTGOING_LINE);
  let bottom = cell_index(vec3u(x, u32(p.y * params.invDx), 0u));
  if (solidDistance[bottom + u32(SEA_LEVEL * params.invDx)] < 1.5 * params.dx) {
    return vec2f(0);
  }

  // Walk down to the first cell that is at least half full, then see how full the one above is.
  var k = u32((SEA_LEVEL + 0.26) * params.invDx);
  while (k > 2u && fillLevels[bottom + k] < 0.5) {
    k--;
  }
  let top =
    (f32(k)
      + 1.0
      + clamp(fillLevels[bottom + k + 1u], 0.0, 0.5)
      - 0.5 * (1.0 - min(fillLevels[bottom + k], 1.0))) * params.dx;
  return vec2f(clamp(top - wave_height(p), -0.12, 0.12), 1.0);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let width = params.gridSize.x;
  if (id.x >= width) {
    return;
  }

  // Smooth along the edge and over time: only the broad rise and fall runs out to sea.
  var sum = vec2f(0);
  for (var i = -4; i <= 4; i++) {
    let x = clamp(i32(id.x) + i, 2, i32(width) - 4);
    sum += difference(u32(x)) * (5.0 - abs(f32(i)));
  }
  let row = params.stepIndex % OUTGOING_ROWS;
  let last = (params.stepIndex + OUTGOING_ROWS - 1u) % OUTGOING_ROWS;
  // Where there is rock the value fades to 0.
  let now = sum.x / 25.0;
  outgoing[row * width + id.x] = mix(outgoing[last * width + id.x], now, 1.0 - exp(-params.dt / 0.035));
}
