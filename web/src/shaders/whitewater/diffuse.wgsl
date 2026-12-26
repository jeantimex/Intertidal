struct Dif { x: vec3f, life: f32, v: vec3f, bits: u32 }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read_write> dif: array<Dif>;
@group(0) @binding(2) var<storage, read> vel: array<vec4f>;
@group(0) @binding(3) var<storage, read> solid: array<f32>;
@group(0) @binding(4) var<storage, read> fill: array<f32>;
@group(0) @binding(5) var<storage, read> raft: array<f32>;
@group(0) @binding(6) var<storage, read> pull: array<f32>;
@group(0) @binding(7) var<storage, read> spot: array<vec4f>;
fn tri_fill(p0: vec3f) -> f32 {
  let g = clamp(p0 * P.invDx - 0.5, vec3f(0), vec3f(P.n) - 1.01); let i = vec3u(g); let f = g - vec3f(i); let b = (i.y * P.n.x + i.x) * P.n.z + i.z; let sx = P.n.z; let sy = P.n.x * P.n.z;
  let z = mix(vec4f(fill[b], fill[b + sx], fill[b + sy], fill[b + sy + sx]), vec4f(fill[b + 1u], fill[b + sx + 1u], fill[b + sy + 1u], fill[b + sy + sx + 1u]), f.z);
  let y = mix(z.xz, z.yw, f.x); return mix(y.x, y.y, f.y);
}
fn pull_at(p: vec2f) -> f32 { let g = clamp(p / P.foamCell - 0.5, vec2f(0), vec2f(P.fn_) - 1.01); let i = vec2u(g); let f = g - vec2f(i); let o = i.y * P.fn_.x + i.x; return mix(mix(pull[o], pull[o + 1u], f.x), mix(pull[o + P.fn_.x], pull[o + P.fn_.x + 1u], f.x), f.y); }
/// Visible bubbles cannot overlap: drift away from any that do.
fn elbow(x: vec3f, r: f32) -> vec2f {
  var s = vec2f(0); let c = vec2i(x.xy / P.foamCell); let n = vec2i(P.fn_);
  for (var i = 0; i < 25; i++) {
    let q = c + vec2i(i % 5, i / 5) - 2; if (any(q < vec2i(0)) || any(q >= n)) { continue; } let o = spot[q.y * n.x + q.x]; if (o.w == 0.0) { continue; }
    let d = x - o.xyz; let l = length(d); let gap = (r + o.w) * 0.92 - l; if (gap > 0.0 && l > 1e-5) { s += d.xy / l * gap * (o.w / (r + o.w)); }
  }
  return s;
}
fn swirl(x: vec3f, k: f32, t: f32) -> vec2f { let p = vec3f(x.xy * k, t); let n = noise(p); return vec2f(noise(p + vec3f(0, 0.08, 0)) - n, n - noise(p + vec3f(0.08, 0, 0))) / 0.08; }
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x + g.y * 65536u; if (i >= P.maxD) { return; } var q = dif[i]; if (q.life <= 0.0) { return; }
  // Foam and bubbles feel the slow forces every other step, one half of them at a time; in between they drift with the water.
  if ((q.bits & 3u) != 0u && (((i >> 8u) ^ P.step) & 1u) == 1u) { dif[i].x = q.x + q.v * P.dt; return; }
  let long = 2.0 * P.dt; let was = q.bits & 3u; let rnd = q.bits >> 2u; let f = tri_fill(q.x); let dt = P.dt; let buried = f >= 0.80 || (f > 0.55 && tri_fill(q.x + vec3f(0, 0, 2.0 * P.dx)) > 0.6); let air = f < 0.10 && (was == 0u || (f < 0.05 && tri_fill(q.x - vec3f(0, 0, 1.4 * P.dx)) < 0.05)); // foam riding just above the surface is still foam
  let kind = select(select(1u, 2u, buried), 0u, air);
  if (kind == 0u) {
    q.v *= 1.0 - (0.9 / (0.35 + hash1(rnd))) * dt * 0.6 * P.drag; q.v.z -= 9.81 * dt; q.x += q.v * dt; q.life -= dt * 0.3; if (was != 0u) { q.life = min(q.life, 1.0); }
  } else if (kind == 1u) {
    let v = velocity(q.x, q.v); if (was == 0u) { q.life = min(q.life, 0.35); }
    let e = vec2f(0.7 * P.dx, 0); let gr = vec3f(tri_fill(q.x + e.xyy) - tri_fill(q.x - e.xyy), tri_fill(q.x + e.yxy) - tri_fill(q.x - e.yxy), tri_fill(q.x + e.yyx) - tri_fill(q.x - e.yyx)) / (1.4 * P.dx); let gl = length(gr);
    var m = v; if (gl > 6.0) { m += gr / gl * clamp((0.45 - f) / gl, -0.6 * P.dx, 0.6 * P.dx) * min(12.0, 1.0 / long); }
    let u = 0.040 + 0.065 * min(length(v), 2.0); let h = 0.005; let r = vec2f(hash1(rnd ^ (P.step * 31u)), hash1(rnd ^ (P.step * 57u))) * 2.0 - 1.0;
    var push = vec2f(pull_at(q.x.xy + vec2f(h, 0)) - pull_at(q.x.xy - vec2f(h, 0)), pull_at(q.x.xy + vec2f(0, h)) - pull_at(q.x.xy - vec2f(0, h))) / (-2.0 * h);
    let fc = min(vec2u(max(q.x.xy, vec2f(0)) / P.foamCell), P.fn_ - 1u); let held = step2(0.10, 0.9, raft[fc.y * P.fn_.x + fc.x]); // inside a raft
    push *= 0.32 / max(length(push), 0.32);
    var curl = vec2f(0); if ((((P.step >> 1u) ^ rnd) & 1u) == 0u) { curl = swirl(q.x, 24.0, P.time * 1.6) * 2.0; } else { curl = swirl(q.x + 3.0, 62.0, P.time * 3.0) * 1.5; } // one of the two scales at a time, twice as strong
    m += vec3f(curl * (u * P.spread * (1.0 - 0.6 * held)) + push + r * 1.7 * sqrt(1.2e-4 / long) * (1.0 - 0.75 * held), 0.0);
    let size = dome_radius(rnd, q.life); if (size > 0.0) { let e = elbow(q.x, size) * 10.0; m += vec3f(e * min(1.0, 0.15 / max(length(e), 1e-6)), 0.0); }
    if (size > 0.0) { m += vec3f(push * 0.8 * P.cohesion, 0.0); }
    q.v = v; q.x += v * dt + (m - v) * long; q.life -= long / P.foamLife * mix(select(1.5, 9.0, dome_radius(rnd, 1.0) > 0.0), 0.65, held); // foam only dies at the surface: thick foam drains slowly, a thin film tears, loose bubbles pop first
  } else { // big bubbles rise fast, fine ones linger as a milky cloud; few die before they surface
    q.v = velocity(q.x, q.v) + vec3f(0, 0, (0.06 + 0.32 * pow(hash1(rnd), 2.0)) * P.rise); q.x += q.v * dt; q.life -= long * 0.12 / P.bubbleLife; }
  let d = tri_solid(q.x); if (d < 0.0) { if (kind == 0u) { q.life = -1.0; } else { q.x += solid_normal(q.x) * min(-d, P.dx); } }
  if (any(q.x < vec3f(1.5 * P.dx)) || any(q.x > DOMAIN - 1.6 * P.dx)) { q.life = -1.0; }
  q.bits = kind | (rnd << 2u); dif[i] = q;
}
