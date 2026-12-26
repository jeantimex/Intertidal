// Mean inner sea level -> slow current that keeps the inlet topped up.
struct State { lift: f32, level: f32, a: f32, b: f32 }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> fill: array<f32>;
@group(0) @binding(2) var<storage, read> solid: array<f32>;
@group(0) @binding(3) var<storage, read_write> S: State;
var<workgroup> tops: array<f32, 60>; // 0: not an open column
fn column(i: u32) {
  let p = vec2f(1.0 + f32(i % 10u) * 0.08, 0.32 + f32(i / 10u) * 0.09); let c = vec2u(p * P.invDx); let o = (c.y * P.n.x + c.x) * P.n.z;
  if (band(p) > 0.0 || solid[o + u32(0.27 * P.invDx)] < 0.0) { return; }
  var k = u32(0.70 * P.invDx); while (k > 2u && fill[o + k] < 0.5) { k--; }
  tops[i] = (f32(k) + 1.0) * P.dx;
}
@compute @workgroup_size(60) fn main(@builtin(local_invocation_index) i: u32) {
  tops[i] = 0.0; column(i); workgroupBarrier(); if (i != 0u) { return; }
  var sum = 0.0; var n = 0.0; for (var j = 0u; j < 60u; j++) { if (tops[j] > 0.0) { sum += tops[j]; n += 1.0; } }
  let level = sum / max(n, 1.0); S.level = level; S.lift = clamp(S.lift + (SEA - level - S.lift) * min(P.dt / 0.45, 1.0), -0.2, 0.2);
}
