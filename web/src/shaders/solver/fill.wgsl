// Smoothed liquid fraction; half of buried volume counts as liquid so walls do not read as free surface.
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> count: array<u32>;
@group(0) @binding(2) var<storage, read> F: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> fill: array<f32>;
fn raw(q: vec3i) -> f32 { let c = vec3u(clamp(q, vec3i(0), vec3i(P.n) - 1)); let i = (c.y * P.n.x + c.x) * P.n.z + c.z; let o = F[i].w; return min(f32(count[i]) / PPC, 2.0) + select(0.0, 0.5 * (1.0 - o), o < 0.5); }
@compute @workgroup_size(4, 4, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= P.n)) { return; } var s = 0.0;
  for (var c = 0; c < 27; c++) { let o = vec3i(c % 3, c / 3 % 3, c / 9) - 1; let w = 2 - abs(o); s += raw(vec3i(g) + o) * f32(w.x * w.y * w.z); }
  fill[(g.y * P.n.x + g.x) * P.n.z + g.z] = s / 64.0;
}
