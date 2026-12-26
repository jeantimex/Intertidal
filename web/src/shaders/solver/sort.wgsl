// Counting sort of particles into 4^3-cell blocks. Keeps grid transfers cache-coherent and moves dead particles to the end.
struct Pos { x: vec3f, id: u32 }
struct Motion { v: vec3f, ax: f32, a: vec2f, b: vec2f, bz: f32, cx: f32, c: vec2f } // velocity and its gradient, row by row
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> pos: array<Pos>;
@group(0) @binding(2) var<storage, read_write> pos2: array<Pos>;
@group(0) @binding(3) var<storage, read_write> bins: array<atomic<u32>>;  // counts, then write cursors
@group(0) @binding(4) var<storage, read_write> sums: array<u32>;          // one per 256 bins
@group(0) @binding(5) var<storage, read_write> dead: array<u32>;          // free count, then free slots
@group(0) @binding(6) var<storage, read> mom: array<Motion>;
@group(0) @binding(7) var<storage, read_write> mom2: array<Motion>;
fn blocks() -> vec3u { return (P.n + 3u) / 4u; }
fn dead_bin() -> u32 { let b = blocks(); return b.x * b.y * b.z; }
fn key(x: vec3f) -> u32 { if (x.x <= 0.0) { return dead_bin(); } let b = blocks(); let c = vec3u(x * P.invDx * 0.25); return (c.y * b.x + c.x) * b.z + c.z; }
@compute @workgroup_size(256) fn tally(@builtin(global_invocation_id) g: vec3u) { let i = g.x + g.y * 65536u; if (i < P.maxP) { atomicAdd(&bins[key(pos[i].x)], 1u); } }
@compute @workgroup_size(64) fn block_sum(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= arrayLength(&sums)) { return; } var s = 0u; for (var i = 0u; i < 256u; i++) { s += atomicLoad(&bins[g.x * 256u + i]); } sums[g.x] = s;
}
@compute @workgroup_size(1) fn scan() { var s = 0u; for (var i = 0u; i < arrayLength(&sums); i++) { let c = sums[i]; sums[i] = s; s += c; } }
@compute @workgroup_size(64) fn spread(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= arrayLength(&sums)) { return; } var s = sums[g.x]; for (var i = 0u; i < 256u; i++) { let c = atomicLoad(&bins[g.x * 256u + i]); atomicStore(&bins[g.x * 256u + i], s); s += c; }
}
@compute @workgroup_size(1) fn free_count() { dead[0] = P.maxP - atomicLoad(&bins[dead_bin()]); }
@compute @workgroup_size(256) fn place(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x + g.y * 65536u; if (i >= P.maxP) { return; } let q = pos[i]; let to = atomicAdd(&bins[key(q.x)], 1u); pos2[to] = q; if (q.x.x > 0.0) { mom2[to] = mom[i]; } dead[i + 1u] = P.maxP - 1u - i;
}
