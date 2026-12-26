@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> a: array<f32>;
@group(0) @binding(2) var<storage, read_write> packed: array<u32>;
@compute @workgroup_size(8, 8, 4) fn main(@builtin(global_invocation_id) g: vec3u) {
  let x = g.x * 2u; if (x >= P.rn.x || g.y >= P.rn.y || g.z >= P.rn.z) { return; } let c = (g.z * P.rn.y + g.y) * P.rn.x + x;
  packed[c / 2u] = pack2x16float(vec2f(a[c], a[c + 1u]));
}
