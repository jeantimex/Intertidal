// Drop rock features the solver cannot resolve, then derive open face fractions.
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> A: array<f32>;
@group(0) @binding(2) var<storage, read_write> B: array<f32>;
fn at(q: vec3i) -> f32 { let c = vec3u(clamp(q, vec3i(0), vec3i(P.n) - 1)); return A[(c.y * P.n.x + c.x) * P.n.z + c.z]; }
@compute @workgroup_size(4, 4, 8) fn blur(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= P.n)) { return; } var s = 0.0;
  for (var c = 0; c < 27; c++) { let o = vec3i(c % 3, c / 3 % 3, c / 9) - 1; let w = 2 - abs(o); s += at(vec3i(g) + o) * f32(w.x * w.y * w.z); }
  B[(g.y * P.n.x + g.x) * P.n.z + g.z] = s / 64.0;
}
