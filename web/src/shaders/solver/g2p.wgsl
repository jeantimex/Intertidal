struct Particle { x: vec3f, id: u32, v: vec3f, pad: f32, c0: vec4f, c1: vec4f, c2: vec4f }
struct Dead { n: atomic<i32>, idx: array<u32> }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read_write> parts: array<Particle>;
@group(0) @binding(2) var<storage, read> vel: array<vec4f>;
@group(0) @binding(3) var<storage, read> solid: array<f32>;
@group(0) @binding(4) var<storage, read> F: array<vec4f>;
@group(0) @binding(5) var<storage, read> count: array<u32>;
@group(0) @binding(6) var<storage, read_write> dead: Dead;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x + g.y * 65536u; if (i >= P.maxP) { return; } var q = parts[i]; if (q.x.x <= 0.0) { return; }
  let x = q.x; let a = gather1(x, 0u); let b = gather1(x, 1u); let c = gather1(x, 2u);
  if (a.w < 1e8) { q.v.x = a.w; q.c0 = vec4f(a.xyz, 0); } else { q.c0 = vec4f(0); }
  if (b.w < 1e8) { q.v.y = b.w; q.c1 = vec4f(b.xyz, 0); } else { q.c1 = vec4f(0); }
  if (c.w < 1e8) { q.v.z = c.w; q.c2 = vec4f(c.xyz, 0); } else { q.c2 = vec4f(0); q.v.z -= 9.81 * P.dt; }
  let l = length(q.v); if (l > 6.0) { q.v *= 6.0 / l; }
  var m = velocity(x + q.v * (0.5 * P.dt), q.v); if (length(m - q.v) > 1.0 + 0.5 * l) { m = q.v; }
  var n = x + m * P.dt; let d = tri_solid(n) - 0.12 * P.dx;
  let cx = vec3u(x * P.invDx); let ci = (cx.y * P.n.x + cx.x) * P.n.z + cx.z; let k = f32(count[ci]); let rnd = hash1(q.id ^ (P.step * 7919u));
  if (d < 0.0) { let s = solid_normal(n); n += s * min(-d, 1.5 * P.dx); let vn = dot(q.v, s); if (vn < 0.0) { q.v -= s * vn; } }
  else if (d < 2.0 * P.dx) { let cap = PPC * (0.15 + F[ci].w); if (k > cap * 1.15 && rnd < 0.8 * (k - cap) / k) { n += solid_normal(n) * P.dx * (0.4 + 0.6 * hash1(q.id)); } }
  n = clamp(n, vec3f(1.05 * P.dx), DOMAIN - 1.6 * P.dx);
  let w = band(n.xy); var kill = d < -1.6 * P.dx;
  if (w > 0.55 && n.z > SEA - 0.2) { kill = kill || n.z > wave_eta(n.xy) + 0.4 * P.dx; }
  if (w > 0.3 && k > 10.0) { kill = kill || rnd < 0.5 * (k - 10.0) / k; }
  if (kill) { n = vec3f(-1); let s = atomicAdd(&dead.n, 1); dead.idx[s] = i; }
  q.x = n; parts[i] = q;
}
