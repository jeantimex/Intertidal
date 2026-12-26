@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read_write> A: array<f32>;
@compute @workgroup_size(4, 4, 8) fn sample_field(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= P.n)) { return; }
  A[(g.y * P.n.x + g.x) * P.n.z + g.z] = field_coarse(vec3f(g) * P.dx) - 0.001;
}
