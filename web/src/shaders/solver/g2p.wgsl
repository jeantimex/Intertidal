struct Pos { x: vec3f, id: u32 }
struct Motion { v: vec3f, ax: f32, a: vec2f, b: vec2f, bz: f32, cx: f32, c: vec2f } // velocity and its gradient, row by row
struct Dead { n: atomic<i32>, idx: array<u32> }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read_write> pos: array<Pos>;
@group(0) @binding(2) var<storage, read> vel: array<vec4f>;
@group(0) @binding(3) var<storage, read> solid: array<f32>;
@group(0) @binding(4) var<storage, read> F: array<vec4f>;
@group(0) @binding(5) var<storage, read> count: array<u32>;
@group(0) @binding(6) var<storage, read_write> dead: Dead;
@group(0) @binding(7) var<storage, read_write> mom: array<Motion>;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x + g.y * 65536u; if (i >= P.maxP) { return; } var q = pos[i]; if (q.x.x <= 0.0) { return; } var qv = mom[i].v; var g0 = vec3f(0); var g1 = vec3f(0); var g2 = vec3f(0);
  let x = q.x; let a = gather1(x, 0u); let b = gather1(x, 1u); let c = gather1(x, 2u);
  if (a.w < 1e8) { qv.x = a.w; g0 = a.xyz; }
  if (b.w < 1e8) { qv.y = b.w; g1 = b.xyz; }
  if (c.w < 1e8) { qv.z = c.w; g2 = c.xyz; } else { qv.z -= 9.81 * P.dt; }
  let l = length(qv); if (l > 6.0) { qv *= 6.0 / l; }
  var m = velocity(x + qv * (0.5 * P.dt), qv); if (length(m - qv) > 1.0 + 0.5 * l) { m = qv; }
  var n = x + m * P.dt; let d = tri_solid(n) - 0.12 * P.dx;
  let cx = vec3u(x * P.invDx); let ci = (cx.y * P.n.x + cx.x) * P.n.z + cx.z; let k = f32(count[ci]); let rnd = hash1(q.id ^ (P.step * 7919u));
  if (d < 0.0) { let s = solid_normal(n); n += s * min(-d, 1.5 * P.dx); let vn = dot(qv, s); if (vn < 0.0) { qv -= s * vn; } }
  else if (d < 2.0 * P.dx) { let cap = PPC * (0.15 + F[ci].w); if (k > cap * 1.15 && rnd < 0.8 * (k - cap) / k) { n += solid_normal(n) * P.dx * (0.4 + 0.6 * hash1(q.id)); } }
  n = clamp(n, vec3f(1.05 * P.dx), DOMAIN - 1.6 * P.dx);
  let w = band(n.xy); var kill = d < -1.6 * P.dx;
  if (w > 0.55 && n.z > SEA - 0.2) { kill = kill || n.z > wave_eta(n.xy) + 0.4 * P.dx; }
  let most = 10.0 + 3.0 * P.calm; // sparse top-ups and early culling lose water; a big sea hides that, a calm one shows it
  if (w > 0.3 && k > most) { kill = kill || rnd < 0.5 * (k - most) / k; }
  if (kill) { n = vec3f(-1); let s = atomicAdd(&dead.n, 1); dead.idx[s] = i; }
  q.x = n; pos[i] = q; mom[i] = Motion(qv, g0.x, g0.yz, g1.xy, g1.z, g2.x, g2.yz);
}
