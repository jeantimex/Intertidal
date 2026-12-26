// Second smoothing pass (same as surfblur), two voxels at a time, which also packs the result for the copy into a texture.
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> a: array<f32>;
@group(0) @binding(2) var<storage, read_write> b: array<f32>;
@group(0) @binding(3) var<storage, read_write> packed: array<u32>;
fn smooth_at(g: vec3u, c: u32) -> f32 {
  let sy = P.rn.x; let sz = P.rn.x * P.rn.y; let m = a[c]; if (any(g == vec3u(0)) || any(g == P.rn - 1u)) { return m; }
  return mix(m, (a[c - 1u] + a[c + 1u] + a[c - sy] + a[c + sy] + a[c - sz] + a[c + sz]) / 6.0, 0.6);
}
@compute @workgroup_size(4, 8, 4) fn main(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_id) l: vec3u) {
  let g = block_org(w) + vec3u(l.x * 2u, l.yz); let x = g.x; if (x >= P.rn.x || g.y >= P.rn.y || g.z >= P.rn.z) { return; } let c = (g.z * P.rn.y + g.y) * P.rn.x + x;
  let v = vec2f(smooth_at(vec3u(x, g.yz), c), smooth_at(vec3u(x + 1u, g.yz), c + 1u)); b[c] = v.x; b[c + 1u] = v.y; packed[c / 2u] = pack2x16float(v);
}
