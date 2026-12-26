// Velocity sampling: faces without trustworthy values take the mean of valid ones (needs P, vel, solid).
struct Gather { v: vec3f, ok: bool, c0: vec3f, c1: vec3f, c2: vec3f }
fn gather1(x: vec3f, a: u32) -> vec4f { // gradient xyz, value; value = 1e9 when nothing is valid
  var o = vec3f(0.5); o[a] = 0.0; let g = clamp(x * P.invDx - o, vec3f(0), vec3f(P.n) - 1.01); let i = vec3u(g); let f = g - vec3f(i);
  let b = (i.y * P.n.x + i.x) * P.n.z + i.z; let sx = P.n.z; let sy = P.n.x * P.n.z;
  var id = array(b, b + sx, b + sy, b + sy + sx); var u: array<f32, 8>; var m: array<u32, 8>; var best = 0u; var all2 = true;
  for (var q = 0u; q < 8u; q++) { let r = vel[id[q & 3u] + (q >> 2u)]; let bits = u32(r.w); let k = select(select(0u, 1u, (bits & (1u << a)) != 0u), 2u, (bits & (8u << a)) != 0u); u[q] = r[a]; m[q] = k; best = max(best, k); all2 = all2 && k == 2u; }
  if (best == 0u) { return vec4f(0, 0, 0, 1e9); }
  if (!all2) { var s = 0.0; var n = 0.0; for (var q = 0u; q < 8u; q++) { if (m[q] == best) { s += u[q]; n += 1.0; } } s /= n; for (var q = 0u; q < 8u; q++) { if (m[q] != best) { u[q] = s; } } }
  let lo = vec4f(u[0], u[1], u[2], u[3]); let hi = vec4f(u[4], u[5], u[6], u[7]); let z = mix(lo, hi, f.z); let dz = hi - lo;
  let xy = mix(z.xz, z.yw, f.x);
  return vec4f(mix(z.y - z.x, z.w - z.z, f.y) * P.invDx, (xy.y - xy.x) * P.invDx, mix(mix(dz.x, dz.y, f.x), mix(dz.z, dz.w, f.x), f.y) * P.invDx, mix(xy.x, xy.y, f.y));
}
fn velocity(x: vec3f, fallback: vec3f) -> vec3f { let a = gather1(x, 0u).w; let b = gather1(x, 1u).w; let c = gather1(x, 2u).w; return select(vec3f(a, b, c), fallback, max(a, max(b, c)) > 1e8); }
fn tri_solid(p: vec3f) -> f32 {
  let g = clamp(p * P.invDx, vec3f(0), vec3f(P.n) - 1.01); let i = vec3u(g); let f = g - vec3f(i); let b = (i.y * P.n.x + i.x) * P.n.z + i.z; let sx = P.n.z; let sy = P.n.x * P.n.z;
  let z = mix(vec4f(solid[b], solid[b + sx], solid[b + sy], solid[b + sy + sx]), vec4f(solid[b + 1u], solid[b + sx + 1u], solid[b + sy + 1u], solid[b + sy + sx + 1u]), f.z);
  let y = mix(z.xz, z.yw, f.x); return mix(y.x, y.y, f.y);
}
fn solid_normal(p: vec3f) -> vec3f { let h = P.dx * 0.7; let e = vec2f(h, 0); return normalize(vec3f(tri_solid(p + e.xyy) - tri_solid(p - e.xyy), tri_solid(p + e.yxy) - tri_solid(p - e.yxy), tri_solid(p + e.yyx) - tri_solid(p - e.yyx)) + vec3f(0, 0, 1e-6)); }
