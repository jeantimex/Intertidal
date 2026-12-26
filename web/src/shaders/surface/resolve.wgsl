@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> dens: array<u32>;
@group(0) @binding(2) var<storage, read> fill: array<f32>;
@group(0) @binding(3) var<storage, read> solid: array<f32>;
@group(0) @binding(4) var<storage, read_write> surf: array<f32>;
fn tri(k: u32, p: vec3f) -> f32 {
  let g = clamp(p, vec3f(0), vec3f(P.n) - 1.01); let i = vec3u(g); let f = g - vec3f(i); let b = (i.y * P.n.x + i.x) * P.n.z + i.z; let sx = P.n.z; let sy = P.n.x * P.n.z; var u: array<f32, 8>;
  for (var q = 0u; q < 8u; q++) { let o = b + (q & 1u) * sx + ((q >> 1u) & 1u) * sy + (q >> 2u); if (k == 0u) { u[q] = fill[o]; } else { u[q] = solid[o]; } }
  let z = mix(vec4f(u[0], u[1], u[2], u[3]), vec4f(u[4], u[5], u[6], u[7]), f.z); let y = mix(z.xz, z.yw, f.x); return mix(y.x, y.y, f.y);
}
@compute @workgroup_size(8, 8, 4) fn main(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_id) l: vec3u) {
  let g = block_org(w) + l;
  if (any(g >= P.rn)) { return; } let c = (g.z * P.rn.y + g.y) * P.rn.x + g.x; let p = (vec3f(g) + 0.5) * 0.5;
  var v = f32(dens[c]) / 4096.0 / 9.97; let f = tri(0u, p - 0.5);
  if (v > 0.02) { v /= max(step2(-0.9, 0.9, tri(1u, p) * P.invDx), 0.45); }   // half the kernel is missing next to rock
  surf[c] = clamp(max(v, step2(0.84, 0.95, f)), 0.0, 1.0);
}
