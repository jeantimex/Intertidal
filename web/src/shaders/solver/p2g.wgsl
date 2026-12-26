// Particles to grid. Neighbouring particles sit next to each other in memory, so each workgroup first adds up its own small
// window of the grid in fast local memory and then writes that once. Sums are integers: the result does not depend on order.
struct Pos { x: vec3f, id: u32 }
struct Motion { v: vec3f, ax: f32, a: vec2f, b: vec2f, bz: f32, cx: f32, c: vec2f } // velocity and its gradient, row by row
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> pos: array<Pos>;
@group(0) @binding(2) var<storage, read_write> grid: array<atomic<i32>>;   // 3 masses + 3 momenta per cell, fixed point
@group(0) @binding(3) var<storage, read_write> count: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read> mom: array<Motion>;
const FIX = 65536.0;
const SIZE = 8u; // window edge: one 4^3 sorting block and two cells of drift and stencil around it
var<workgroup> near: array<atomic<i32>, 3072>;
var<workgroup> start: vec3i;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u, @builtin(local_invocation_index) li: u32) {
  let i = g.x + g.y * 65536u; var q = Pos(vec3f(-1), 0u); if (i < P.maxP) { q = pos[i]; }
  if (li == 128u) { start = vec3i(vec3u(max(q.x, vec3f(0)) * P.invDx * 0.25) * 4u) - 2; }
  let lo = workgroupUniformLoad(&start);
  if (q.x.x > 0.0) {
    let m = mom[i]; let cell = vec3u(q.x * P.invDx); atomicAdd(&count[(cell.y * P.n.x + cell.x) * P.n.z + cell.z], 1u);
    let C = array(vec3f(m.ax, m.a), vec3f(m.b, m.bz), vec3f(m.cx, m.c));
    for (var a = 0u; a < 3u; a++) {
      var o = vec3f(0.5); o[a] = 0.0; let p = q.x * P.invDx - o; let b = vec3u(p); let f = p - vec3f(b);
      let r = vec3i(b) - lo; let local = all(r >= vec3i(0)) && all(r < vec3i(i32(SIZE) - 1));
      for (var n = 0u; n < 8u; n++) {
        let d = vec3u(n & 1u, (n >> 1u) & 1u, n >> 2u); let w3 = mix(1.0 - f, f, vec3f(d)); let w = w3.x * w3.y * w3.z;
        let u = m.v[a] + dot(C[a], (vec3f(d) - f) * P.dx) * P.apic; let mass = i32(w * FIX); let push = i32(w * u * FIX);
        if (local) { let s = vec3u(r) + d; let c = ((s.y * SIZE + s.x) * SIZE + s.z) * 6u + a; atomicAdd(&near[c], mass); atomicAdd(&near[c + 3u], push); }
        else { let c = (((b.y + d.y) * P.n.x + b.x + d.x) * P.n.z + b.z + d.z) * 6u + a; atomicAdd(&grid[c], mass); atomicAdd(&grid[c + 3u], push); }
      }
    }
  }
  workgroupBarrier();
  for (var k = li; k < SIZE * SIZE * SIZE; k += 256u) {
    let s = vec3i(vec3u((k / SIZE) % SIZE, k / (SIZE * SIZE), k % SIZE)) + lo; if (any(s < vec3i(0)) || any(s >= vec3i(P.n))) { continue; }
    let c = ((u32(s.y) * P.n.x + u32(s.x)) * P.n.z + u32(s.z)) * 6u;
    for (var a = 0u; a < 6u; a++) { let v = atomicLoad(&near[k * 6u + a]); if (v != 0) { atomicAdd(&grid[c + a], v); } }
  }
}
