// Whitewater is born where water traps air: near the surface, where streams run into each other or a crest tumbles, the more so the
// faster it moves (after Ihmsen et al. 2012, "Unified Spray, Foam and Bubbles for Particle-Based Fluids"). Water that only slides
// along a wall counts for little. The air is carried down as bubbles, and the harder the crash, the longer its foam lasts.
// More foam drifts in from the open sea.
struct Pos { x: vec3f, id: u32 }
struct Motion { v: vec3f, ax: f32, a: vec2f, b: vec2f, bz: f32, cx: f32, c: vec2f } // velocity and its gradient, row by row
struct Dif { x: vec3f, life: f32, v: vec3f, bits: u32 } // bits: kind (0 spray 1 foam 2 bubble) | random << 2
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> pos: array<Pos>;
@group(0) @binding(2) var<storage, read> fill: array<f32>;
@group(0) @binding(3) var<storage, read_write> dif: array<Dif>;
@group(0) @binding(4) var<storage, read_write> head: atomic<u32>;
@group(0) @binding(6) var<storage, read> mom: array<Motion>;
/// Slots are handed out in a circle, replacing the oldest. Above the default amount that would thin out foam that is still
/// visible, so then live slots are passed over for a few tries.
fn put(x: vec3f, life: f32, v: vec3f, kind: u32, h: u32) {
  let tries = u32(6.0 * clamp(P.swell.w - 1.0, 0.0, 1.0) + hash1(h));
  var i = atomicAdd(&head, 1u) % P.maxD; for (var k = 0u; k < tries && dif[i].life > 0.0; k++) { i = atomicAdd(&head, 1u) % P.maxD; }
  let coarse = noise(vec3f(x.xy * 11.0, P.time * 0.8)) + 0.5 * noise(vec3f(x.xy * 27.0, P.time * 1.5 + 9.0)) > 0.20; // see dome_radius
  dif[i] = Dif(x, life, v, kind | (((h & 0x1fffffffu) | select(0u, 0x20000000u, coarse)) << 2u));
}
fn lace(x: vec2f, r: f32) -> bool {
  let p = vec3f(x, P.time * 0.05) * 5.0; let q = p + vec3f(noise(p * 1.3 + 5.0), noise(p * 1.3 + 9.0), 0.0) * 0.7;
  let a = 1.0 - abs(noise(q * 1.7) * 2.2); let b = 1.0 - abs(noise(q * 4.3 + 3.0) * 2.2);
  return r < step2(0.55, 1.0, a * 0.65 + b * 0.45) * step2(-0.05, 0.35, fbm(p * 0.6 + 20.0, 3));
}
/// Leftover foam on calm water: round patches of several sizes with a few threads between them.
fn patches(x: vec2f, r: f32) -> bool {
  let p = vec3f(x, P.time * 0.03); let q = p + vec3f(noise(p * 9.0 + 5.0), noise(p * 9.0 + 9.0), 0.0) * 0.035; let field = noise(p * 2.2 + 31.0);
  let blobs = max(step2(0.30, 0.40, noise(q * 9.0) + 0.35 * field), step2(0.38, 0.48, noise(q * 21.0 + 7.0) + 0.3 * field)); let thread = step2(0.93, 0.98, 1.0 - abs(noise(q * 7.0 + 17.0))) * step2(-0.05, 0.15, field);
  return r < max(blobs, thread * 0.6);
}
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x + g.y * 65536u; if (i >= P.maxP) { return; } let q = pos[i]; if (q.x.x <= 0.0) { return; }
  if (any(q.x < vec3f(4.0 * P.dx)) || any(q.x > DOMAIN - 4.0 * P.dx)) { return; } // water jammed against a wall shears hard, but its foam would leave the domain at once and only use up slots
  let c = vec3u(q.x * P.invDx); let ci = (c.y * P.n.x + c.x) * P.n.z + c.z; let f = fill[ci]; if (f < 0.06 || f > 0.93) { return; }
  let sx = P.n.z; let sy = P.n.x * P.n.z; if (min(fill[ci + 2u], min(min(fill[ci + 2u * sx], fill[ci - 2u * sx]), min(fill[ci + 2u * sy], fill[ci - 2u * sy]))) > 0.40) { return; } // no open air nearby
  let m = mom[i]; let h = hash3(i32(i), i32(P.step), 17); let r = vec4f(hash1(h), hash1(h + 1u), hash1(h + 2u), hash1(h + 3u)); let w = band(q.x.xy);
  let per = f32(P.maxD) / 1.0e6 * 1.3e6 / f32(P.maxP); // keep areal foam density independent of tier
  if (w > 0.05) { if (w < 0.7 && r.x < 14.0 * P.dt * per * P.swell.w * P.seaFoam && lace(q.x.xy - DIR * 0.45 * P.time, r.y)) { put(q.x, 0.4 + 2.6 * r.z, m.v, 1u, h); } return; }
  // Calm water keeps slowly drifting patches of old foam.
  if (P.calm > 0.0 && f < 0.6 && r.x < 9.0 * P.calm * P.dt * per * P.swell.w * P.seaFoam && patches(q.x.xy - DIR * 0.04 * P.time, r.y)) { put(q.x, 3.0 + 6.0 * r.z, m.v, 1u, h); }
  // Velocity gradient, rows (ax, a), (b, bz), (cx, c): squeezing counts in full, shear and spin for less.
  let squeeze = min(vec3f(m.ax, m.b.y, m.c.y), vec3f(0)); let sheer = vec3f(m.a.x + m.b.x, m.a.y + m.cx, m.bz + m.c.x) * 0.5; let spin = vec3f(m.a.x - m.b.x, m.a.y - m.cx, m.bz - m.c.x) * 0.5;
  let sd = 0.42 * P.dx * sqrt(2.6 * dot(squeeze, squeeze) + 0.8 * dot(sheer, sheer) + 0.5 * dot(spin, spin)) * sqrt(0.012 / P.dx); let sp = length(m.v);
  let rate = 150.0 * per * P.swell.w * step2(0.06 * P.shear, 0.40 * P.shear, sd) * step2(0.15 * P.fast, 1.2 * P.fast, sp);
  let force = step2(0.10 * P.shear, 0.60 * P.shear, sd) * step2(0.3, 2.0, sp); // how hard the crash is
  var k = i32(rate * P.dt + r.x);
  while (k > 0) {
    let h2 = hash3(i32(h), k, 3); let e = vec3f(hash1(h2), hash1(h2 + 1u), hash1(h2 + 2u)); let j = e * 2.0 - 1.0; let u = hash1(h2 + 3u);
    if (f < 0.36 && sp > 0.9 && u < 0.46 * P.spray) { put(q.x + j * 0.35 * P.dx, 3.0, m.v * (1.0 + 0.25 * e.x) + j.yzx * 0.22 * sp, 0u, h2); }
    else { put(q.x + j * 0.35 * P.dx - vec3f(0, 0, 0.09 * force * e.z * e.z), (1.4 + 5.0 * force) * -log(max(1.0 - 0.95 * e.y, 1e-3)) + 0.25, m.v, 1u, h2); }
    k--;
  }
}
