@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> a: array<f32>;
@group(0) @binding(2) var<storage, read_write> b: array<f32>;
@compute @workgroup_size(8, 8, 4) fn main(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_id) l: vec3u) {
  let g = block_org(w) + l;
  if (any(g >= P.rn)) { return; } let sy = P.rn.x; let sz = P.rn.x * P.rn.y; let c = g.z * sz + g.y * sy + g.x; let m = a[c];
  if (any(g == vec3u(0)) || any(g == P.rn - 1u)) { b[c] = m; return; }
  b[c] = mix(m, (a[c - 1u] + a[c + 1u] + a[c - sy] + a[c + sy] + a[c - sz] + a[c + sz]) / 6.0, 0.6);
}
