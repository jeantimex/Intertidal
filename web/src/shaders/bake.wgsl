// One-off precomputation: rock volume texture for rendering, cut-cell geometry for the solver.
struct Slab { origin: vec3f, vox: f32, size: vec3u, z0: u32 }
@group(0) @binding(0) var<uniform> S: Slab;
@group(0) @binding(1) var<storage, read_write> packed: array<u32>;
@compute @workgroup_size(8, 8, 1) fn rock(@builtin(global_invocation_id) g: vec3u) {
  let x = g.x * 2u; let z = g.z + S.z0;
  let a = field_coarse(S.origin + (vec3f(vec3u(x, g.y, z)) + 0.5) * S.vox); let b = field_coarse(S.origin + (vec3f(vec3u(x + 1u, g.y, z)) + 0.5) * S.vox);
  packed[(g.z * S.size.y + g.y) * (S.size.x / 2u) + g.x] = pack2x16float(vec2f(a, b));
}
