// Foam holds together. Bubbles push each other apart where they are crowded and are drawn towards foam a little further away, so
// foam that has thinned out draws together a little. Too much of this pulls a sheet apart into ropes. The result is a potential that
// foam slides down.
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> raft: array<f32>;      // foam per area, 1 = one closed layer
@group(0) @binding(2) var<storage, read_write> wide: array<f32>;  // the same, blurred along x
@group(0) @binding(3) var<storage, read_write> pull: array<f32>;
const REACH = 8;
fn weight(i: i32) -> f32 { return exp(-f32(i * i) / 18.0) / 7.47; }
@compute @workgroup_size(8, 8) fn across(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= P.fn_)) { return; } let n = vec2i(P.fn_); let q = vec2i(g.xy); var s = 0.0;
  for (var i = -REACH; i <= REACH; i++) { s += min(raft[q.y * n.x + clamp(q.x + i, 0, n.x - 1)], 1.6) * weight(i); } wide[q.y * n.x + q.x] = s;
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= P.fn_)) { return; } let n = vec2i(P.fn_); let q = vec2i(g.xy); var s = 0.0;
  for (var i = -REACH; i <= REACH; i++) { s += wide[clamp(q.y + i, 0, n.y - 1) * n.x + q.x] * weight(i); }
  let r = raft[q.y * n.x + q.x]; let loose = clamp(r - 0.35, 0.0, 8.0); // without cohesion: only crowding matters
  pull[q.y * n.x + q.x] = mix(7.5e-4 * loose, 1.3e-3 * min(r * r, 9.0), min(0.12 * P.cohesion, 1.0)) - 4.0e-4 * P.cohesion * s;
}
