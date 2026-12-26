// Most of the render grid is air or rock. These two kernels list the 8^3 voxel blocks (4^3 solver cells) near water, and the
// surface passes then visit only those. A block that has just run dry is listed once more, which resets it to zero.
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> count: array<u32>;
@group(0) @binding(2) var<storage, read_write> wetNow: array<u32>;
@group(0) @binding(3) var<storage, read_write> wetWas: array<u32>;
@group(0) @binding(4) var<storage, read_write> blockList: array<u32>;
@group(0) @binding(5) var<storage, read_write> blockArgs: array<atomic<u32>, 4>;
fn size() -> vec3u { return (P.rn + 7u) / 8u; }
fn at(g: vec3u) -> u32 { return (g.z * size().y + g.y) * size().x + g.x; }
@compute @workgroup_size(4, 4, 4) fn mark(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= size())) { return; } let lo = g * 4u; let hi = min(lo + 4u, P.n); var n = 0u;
  for (var y = lo.y; y < hi.y; y++) { for (var x = lo.x; x < hi.x; x++) { for (var z = lo.z; z < hi.z; z++) { n |= count[(y * P.n.x + x) * P.n.z + z]; } } }
  wetNow[at(g)] = min(n, 1u);
}
@compute @workgroup_size(4, 4, 4) fn list(@builtin(global_invocation_id) g: vec3u) {
  let s = size(); if (any(g >= s)) { return; } let lo = max(g, vec3u(1)) - 1u; let hi = min(g + 2u, s); var n = 0u;
  for (var z = lo.z; z < hi.z; z++) { for (var y = lo.y; y < hi.y; y++) { for (var x = lo.x; x < hi.x; x++) { n |= wetNow[at(vec3u(x, y, z))]; } } }
  let b = at(g); if ((n | wetWas[b]) != 0u) { blockList[atomicAdd(&blockArgs[0], 1u)] = g.x | (g.y << 10u) | (g.z << 20u); } wetWas[b] = n;
}
