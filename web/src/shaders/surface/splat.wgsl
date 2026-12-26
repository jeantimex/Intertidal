// Particles -> fine density grid (x-fastest so it can be copied into a texture). Like p2g, each workgroup adds up a window of
// the grid locally before writing it.
struct Pos { x: vec3f, id: u32 }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> pos: array<Pos>;
@group(0) @binding(2) var<storage, read> fill: array<f32>;
@group(0) @binding(3) var<storage, read_write> dens: array<atomic<u32>>;
const SIZE = 16; // one sorting block is 8 voxels wide; the kernel and drift reach 4 further
var<workgroup> near: array<atomic<u32>, 3840>; // 16 x 16 x 15: leaves room for the other shared variables in 16 KiB
var<workgroup> start: vec3i;
var<workgroup> used: atomic<u32>;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u, @builtin(local_invocation_index) li: u32) {
  let i = g.x + g.y * 65536u; var q = vec3f(-1); if (i < P.maxP) { q = pos[i].x; }
  if (li == 128u) { start = vec3i(vec3u(max(q, vec3f(0)) * P.invDx * 0.25) * 8u) - 4; } let from_ = workgroupUniformLoad(&start);
  var go = q.x > 0.0; if (go) { let c = vec3u(q * P.invDx); go = fill[(c.y * P.n.x + c.x) * P.n.z + c.z] <= 0.985; } // buried ones: filled in by resolve
  if (go) {
    let p = q / P.vox - 0.5; let lo = vec3i(ceil(p - 2.5)); let ih = 1.0 / 6.25; let r = lo - from_; let local = all(r >= vec3i(0)) && all(r < vec3i(SIZE - 4, SIZE - 4, SIZE - 5)); if (local) { atomicStore(&used, 1u); }
    for (var z = 0; z < 5; z++) { let dz = f32(lo.z + z) - p.z; for (var y = 0; y < 5; y++) {
      let dy = f32(lo.y + y) - p.y; if (1.0 - (dy * dy + dz * dz) * ih <= 0.0) { continue; } let yz = lo.yz + vec2i(y, z); if (any(yz < vec2i(0)) || any(yz >= vec2i(P.rn.yz))) { continue; }
      let row = (u32(yz.y) * P.rn.y + u32(yz.x)) * P.rn.x; let own = ((r.z + z) * SIZE + r.y + y) * SIZE + r.x;
      for (var x = 0; x < 5; x++) {
        let vx = lo.x + x; let d = vec3f(f32(vx) - p.x, dy, dz); let t = 1.0 - dot(d, d) * ih; if (t <= 0.0 || vx < 0 || vx >= i32(P.rn.x)) { continue; }
        let v = u32(t * t * t * 4096.0); if (local) { atomicAdd(&near[own + x], v); } else { atomicAdd(&dens[row + u32(vx)], v); }
      }
    } }
  }
  workgroupBarrier(); if (atomicLoad(&used) == 0u) { return; }
  for (var k = i32(li); k < SIZE * SIZE * (SIZE - 1); k += 256) {
    let v = atomicLoad(&near[k]); if (v == 0u) { continue; } let s = vec3u(vec3i(k % SIZE, (k / SIZE) % SIZE, k / (SIZE * SIZE)) + from_); atomicAdd(&dens[(s.z * P.rn.y + s.y) * P.rn.x + s.x], v);
  }
}
