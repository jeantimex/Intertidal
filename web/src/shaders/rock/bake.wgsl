// One-off precomputation of the rock distance volume: shape, then support, then honest distances.
struct Slab { origin: vec3f, vox: f32, size: vec3u, z0: u32 }
@group(0) @binding(0) var<uniform> S: Slab;
@group(0) @binding(1) var<storage, read_write> raw: array<f32>;
@group(0) @binding(2) var<storage, read_write> below: array<f32>; // top slice of the previous slab
@group(0) @binding(3) var<storage, read_write> packed: array<u32>;
@compute @workgroup_size(8, 8, 1) fn rock(@builtin(global_invocation_id) g: vec3u) {
  raw[(g.z * S.size.y + g.y) * S.size.x + g.x] = field_coarse(S.origin + (vec3f(vec3u(g.xy, g.z + S.z0)) + 0.5) * S.vox);
}
/// Displacing a surface in 3D can leave plates and crumbs hanging in the air. Once a column has left the rock it stays at
/// least that clear of it all the way up, so everything that remains rests on the sea bed.
@compute @workgroup_size(8, 8, 1) fn settle(@builtin(global_invocation_id) g: vec3u) {
  let row = g.y * S.size.x + g.x * 2u; let layer = S.size.x * S.size.y; var a = vec2f(-1.0); if (S.z0 > 0u) { a = vec2f(below[row], below[row + 1u]); }
  for (var z = 0u; z < 8u; z++) {
    let i = z * layer + row; let r = vec2f(raw[i], raw[i + 1u]); a = select(r, max(r, a), a > vec2f(0)); packed[i / 2u] = pack2x16float(a);
  }
  below[row] = a.x; below[row + 1u] = a.y;
}
