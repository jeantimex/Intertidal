// Foam per area (raft pressure) and bubbles per volume (milky water).
struct Dif { x: vec3f, life: f32, v: vec3f, bits: u32 }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> dif: array<Dif>;
@group(0) @binding(2) var<storage, read_write> acc: array<atomic<u32>>; // raft cells, then volume cells
@group(0) @binding(3) var<storage, read_write> spot: array<vec4f>; // one visible bubble per raft cell: position, radius
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x + g.y * 65536u; if (i >= P.maxD) { return; } let q = dif[i]; if (q.life <= 0.0) { return; } let k = q.bits & 3u;
  if (k == 1u) { let c = vec2u(q.x.xy / P.foamCell); atomicAdd(&acc[c.y * P.fn_.x + c.x], 1u); let r = dome_radius(q.bits >> 2u, q.life); if (r > 0.0) { spot[c.y * P.fn_.x + c.x] = vec4f(q.x, r); } }
  if (k == 2u) { let c = vec3u(q.x * P.invDx * 0.5); atomicAdd(&acc[P.fn_.x * P.fn_.y + (c.y * P.wn.x + c.x) * P.wn.z + c.z], 1u); }
}
