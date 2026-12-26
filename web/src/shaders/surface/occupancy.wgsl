// Per 8^3 block (plus a one-voxel border): highest and lowest density, for skipping uniform space.
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> a: array<f32>;
@group(0) @binding(3) var<storage, read> wetWas: array<u32>;
@group(0) @binding(2) var tex: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(4, 4, 4) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g * 8u >= P.rn)) { return; } let s = (P.rn + 7u) / 8u; if (wetWas[(g.z * s.y + g.y) * s.x + g.x] == 0u) { textureStore(tex, g, vec4f(0)); return; }
  var hi = 0.0; var lo = 1.0; let n = vec3i(P.rn);
  for (var z = -1; z < 9; z++) { for (var y = -1; y < 9; y++) { let q = clamp(vec3i(g * 8u) + vec3i(0, y, z), vec3i(0), n - 1); let r = (q.z * n.y + q.y) * n.x;
    for (var x = -1; x < 9; x++) { let v = a[r + clamp(i32(g.x * 8u) + x, 0, n.x - 1)]; hi = max(hi, v); lo = min(lo, v); } } }
  textureStore(tex, g, vec4f(hi, lo, 0, 0));
}
