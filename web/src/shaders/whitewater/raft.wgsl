@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> acc: array<u32>;
@group(0) @binding(2) var<storage, read_write> raft: array<f32>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= P.fn_)) { return; } var s = 0.0; let w = array(1.0, 4.0, 6.0, 4.0, 1.0);
  for (var i = 0; i < 25; i++) { let o = vec2i(i % 5, i / 5); let c = vec2u(clamp(vec2i(g.xy) + o - 2, vec2i(0), vec2i(P.fn_) - 1)); s += f32(acc[c.y * P.fn_.x + c.x]) * w[o.x] * w[o.y]; }
  let full = 26.0 * (P.foamCell / 0.006) * (P.foamCell / 0.006) * f32(P.maxD) / 2.5e6; // particles in one closed layer
  raft[g.y * P.fn_.x + g.x] = s / 256.0 / full;
}
