struct Particle { x: vec3f, id: u32, v: vec3f, pad: f32, c0: vec4f, c1: vec4f, c2: vec4f }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> parts: array<Particle>;
@group(0) @binding(2) var<storage, read_write> grid: array<atomic<i32>>;   // 3 masses + 3 momenta per cell, fixed point
@group(0) @binding(3) var<storage, read_write> count: array<atomic<u32>>;
const FIX = 65536.0;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x + g.y * 65536u; if (i >= P.maxP) { return; } let q = parts[i]; if (q.x.x <= 0.0) { return; }
  let cell = vec3u(q.x * P.invDx); atomicAdd(&count[(cell.y * P.n.x + cell.x) * P.n.z + cell.z], 1u);
  let C = array(q.c0.xyz, q.c1.xyz, q.c2.xyz);
  for (var a = 0u; a < 3u; a++) {
    var o = vec3f(0.5); o[a] = 0.0; let p = q.x * P.invDx - o; let b = vec3u(p); let f = p - vec3f(b);
    for (var n = 0u; n < 8u; n++) {
      let d = vec3u(n & 1u, (n >> 1u) & 1u, n >> 2u); let w3 = mix(1.0 - f, f, vec3f(d)); let w = w3.x * w3.y * w3.z;
      let u = q.v[a] + dot(C[a], (vec3f(d) - f) * P.dx); let c = (((b.y + d.y) * P.n.x + b.x + d.x) * P.n.z + b.z + d.z) * 6u + a;
      atomicAdd(&grid[c], i32(w * FIX)); atomicAdd(&grid[c + 3u], i32(w * u * FIX));
    }
  }
}
