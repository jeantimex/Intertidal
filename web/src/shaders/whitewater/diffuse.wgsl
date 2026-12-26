struct Dif { x: vec3f, life: f32, v: vec3f, bits: u32 }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read_write> dif: array<Dif>;
@group(0) @binding(2) var<storage, read> vel: array<vec4f>;
@group(0) @binding(3) var<storage, read> solid: array<f32>;
@group(0) @binding(4) var<storage, read> fill: array<f32>;
@group(0) @binding(5) var<storage, read> raft: array<f32>;
fn tri_fill(p0: vec3f) -> f32 {
  let g = clamp(p0 * P.invDx - 0.5, vec3f(0), vec3f(P.n) - 1.01); let i = vec3u(g); let f = g - vec3f(i); let b = (i.y * P.n.x + i.x) * P.n.z + i.z; let sx = P.n.z; let sy = P.n.x * P.n.z;
  let z = mix(vec4f(fill[b], fill[b + sx], fill[b + sy], fill[b + sy + sx]), vec4f(fill[b + 1u], fill[b + sx + 1u], fill[b + sy + 1u], fill[b + sy + sx + 1u]), f.z);
  let y = mix(z.xz, z.yw, f.x); return mix(y.x, y.y, f.y);
}
fn raft_at(p: vec2f) -> f32 { let g = clamp(p / P.foamCell - 0.5, vec2f(0), vec2f(P.fn_) - 1.01); let i = vec2u(g); let f = g - vec2f(i); let o = i.y * P.fn_.x + i.x; return clamp(mix(mix(raft[o], raft[o + 1u], f.x), mix(raft[o + P.fn_.x], raft[o + P.fn_.x + 1u], f.x), f.y) - 0.35, 0.0, 8.0); }
fn swirl(x: vec3f, k: f32, t: f32) -> vec2f { let p = vec3f(x.xy * k, t); let n = noise(p); return vec2f(noise(p + vec3f(0, 0.08, 0)) - n, n - noise(p + vec3f(0.08, 0, 0))) / 0.08; }
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x + g.y * 65536u; if (i >= P.maxD) { return; } var q = dif[i]; if (q.life <= 0.0) { return; }
  let was = q.bits & 3u; let rnd = q.bits >> 2u; let f = tri_fill(q.x); let dt = P.dt; let buried = f >= 0.80 || (f > 0.55 && tri_fill(q.x + vec3f(0, 0, 2.0 * P.dx)) > 0.6); let kind = select(select(1u, 2u, buried), 0u, f < 0.10);
  if (kind == 0u) {
    q.v *= 1.0 - (0.9 / (0.35 + hash1(rnd))) * dt * 0.6; q.v.z -= 9.81 * dt; q.x += q.v * dt; q.life -= dt * 0.3; if (was != 0u) { q.life = min(q.life, 1.0); }
  } else if (kind == 1u) {
    let v = velocity(q.x, q.v); if (was == 0u) { q.life = min(q.life, 0.35); }
    let e = vec2f(0.7 * P.dx, 0); let gr = vec3f(tri_fill(q.x + e.xyy) - tri_fill(q.x - e.xyy), tri_fill(q.x + e.yxy) - tri_fill(q.x - e.yxy), tri_fill(q.x + e.yyx) - tri_fill(q.x - e.yyx)) / (1.4 * P.dx); let gl = length(gr);
    var m = v; if (gl > 6.0) { m += gr / gl * clamp((0.45 - f) / gl, -0.6 * P.dx, 0.6 * P.dx) * min(12.0, 1.0 / dt); }
    let u = 0.040 + 0.065 * min(length(v), 2.0); let h = 0.005; let r = vec2f(hash1(rnd ^ (P.step * 31u)), hash1(rnd ^ (P.step * 57u))) * 2.0 - 1.0;
    var push = vec2f(raft_at(q.x.xy + vec2f(h, 0)) - raft_at(q.x.xy - vec2f(h, 0)), raft_at(q.x.xy + vec2f(0, h)) - raft_at(q.x.xy - vec2f(0, h))) * (-7.5e-4 / (2.0 * h)); push *= 0.32 / max(length(push), 0.32);
    m += vec3f((swirl(q.x, 24.0, P.time * 1.6) + swirl(q.x + 3.0, 62.0, P.time * 3.0) * 0.75) * u + push + r * 1.7 * sqrt(1.2e-4 / dt), 0.0);
    q.v = v; q.x += m * dt; q.life -= dt;
  } else { q.v = velocity(q.x, q.v) + vec3f(0, 0, 0.22 + 0.22 * hash1(rnd)); q.x += q.v * dt; q.life -= dt * 0.7; }
  let d = tri_solid(q.x); if (d < 0.0) { if (kind == 0u) { q.life = -1.0; } else { q.x += solid_normal(q.x) * min(-d, P.dx); } }
  if (any(q.x < vec3f(1.5 * P.dx)) || any(q.x > DOMAIN - 1.6 * P.dx)) { q.life = -1.0; }
  q.bits = kind | (rnd << 2u); dif[i] = q;
}
