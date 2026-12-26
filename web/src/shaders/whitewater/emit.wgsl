// Whitewater birth where near-surface water shears (trapped air), plus foam drifting in from the open sea.
struct Particle { x: vec3f, id: u32, v: vec3f, pad: f32, c0: vec4f, c1: vec4f, c2: vec4f }
struct Dif { x: vec3f, life: f32, v: vec3f, bits: u32 } // bits: kind (0 spray 1 foam 2 bubble) | random << 2
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> parts: array<Particle>;
@group(0) @binding(2) var<storage, read> fill: array<f32>;
@group(0) @binding(3) var<storage, read_write> dif: array<Dif>;
@group(0) @binding(4) var<storage, read_write> head: atomic<u32>;
fn put(x: vec3f, life: f32, v: vec3f, kind: u32, h: u32) { dif[atomicAdd(&head, 1u) % P.maxD] = Dif(x, life, v, kind | (h << 2u)); }
fn lace(x: vec2f, r: f32) -> bool {
  let p = vec3f(x, P.time * 0.05) * 5.0; let q = p + vec3f(noise(p * 1.3 + 5.0), noise(p * 1.3 + 9.0), 0.0) * 0.7;
  let a = 1.0 - abs(noise(q * 1.7) * 2.2); let b = 1.0 - abs(noise(q * 4.3 + 3.0) * 2.2);
  return r < step2(0.55, 1.0, a * 0.65 + b * 0.45) * step2(-0.05, 0.35, fbm(p * 0.6 + 20.0, 3));
}
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x + g.y * 65536u; if (i >= P.maxP) { return; } let q = parts[i]; if (q.x.x <= 0.0) { return; }
  let c = vec3u(q.x * P.invDx); let ci = (c.y * P.n.x + c.x) * P.n.z + c.z; let f = fill[ci]; if (f < 0.06 || f > 0.93) { return; }
  let sx = P.n.z; let sy = P.n.x * P.n.z; if (min(fill[ci + 2u], min(min(fill[ci + 2u * sx], fill[ci - 2u * sx]), min(fill[ci + 2u * sy], fill[ci - 2u * sy]))) > 0.40) { return; } // no open air nearby
  let h = hash3(i32(i), i32(P.step), 17); let r = vec4f(hash1(h), hash1(h + 1u), hash1(h + 2u), hash1(h + 3u)); let w = band(q.x.xy);
  let per = f32(P.maxD) / 1.0e6 * 1.3e6 / f32(P.maxP); // keep areal foam density independent of tier
  if (w > 0.05) { if (w < 0.7 && r.x < 30.0 * P.dt * per * P.swell.w && lace(q.x.xy - DIR * 0.45 * P.time, r.y)) { put(q.x, 0.4 + 2.6 * r.z, q.v, 1u, h); } return; }
  let sd = 0.42 * P.dx * length(vec3f(length(q.c0.xyz), length(q.c1.xyz), length(q.c2.xyz))) * sqrt(0.012 / P.dx); let sp = length(q.v);
  let rate = 620.0 * per * P.swell.w * step2(0.06, 0.40, sd) * step2(0.15, 1.2, sp);
  var k = i32(rate * P.dt + r.x);
  while (k > 0) {
    let h2 = hash3(i32(h), k, 3); let e = vec3f(hash1(h2), hash1(h2 + 1u), hash1(h2 + 2u)); let j = e * 2.0 - 1.0; let u = hash1(h2 + 3u);
    if (f < 0.36 && sp > 0.9 && u < 0.12) { put(q.x + j * 0.35 * P.dx, 3.0, q.v * (1.0 + 0.25 * e.x) + j.yzx * 0.22 * sp, 0u, h2); }
    else { put(q.x + j * 0.35 * P.dx, select(1.6 + 6.5 * e.y, 0.3 + 0.9 * e.y, e.z < 0.45), q.v, 1u, h2); }
    k--;
  }
}
