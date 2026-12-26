struct Pos { x: vec3f, id: u32 }
struct Motion { v: vec3f, ax: f32, a: vec2f, b: vec2f, bz: f32, cx: f32, c: vec2f } // velocity and its gradient, row by row
struct Dead { n: atomic<i32>, idx: array<u32> }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read_write> pos: array<Pos>;
@group(0) @binding(2) var<storage, read> solid: array<f32>;
@group(0) @binding(3) var<storage, read> F: array<vec4f>;
@group(0) @binding(4) var<storage, read> count: array<u32>;
@group(0) @binding(5) var<storage, read_write> dead: Dead;
@group(0) @binding(6) var<storage, read_write> mom: array<Motion>;
override INIT: bool = false;
fn spawn(g: vec3u, c: u32, m: u32, w: f32) {
  for (var q = 0u; q < m; q++) {
    let h = hash3(i32(c), i32(q), i32(P.step)); let r = vec3f(vec3u(h & 1023u, (h >> 10u) & 1023u, h >> 22u)) / 1024.0;
    let x = (vec3f(g) + (vec3f(vec3u(q & 1u, (q >> 1u) & 1u, q >> 2u)) + r) * 0.5) * P.dx;
    let s = vec3u(x * P.invDx + 0.5); if (solid[(s.y * P.n.x + s.x) * P.n.z + s.z] < 0.1 * P.dx) { continue; }
    let i = atomicSub(&dead.n, 1) - 1; if (i < 0) { atomicAdd(&dead.n, 1); return; }
    let to = dead.idx[i]; pos[to] = Pos(x, h); mom[to] = Motion(wave_vel(x) * w, 0.0, vec2f(0), vec2f(0), 0.0, 0.0, vec2f(0));
  }
}
@compute @workgroup_size(4, 4, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= P.n - 1u) || any(g < vec3u(1))) { return; } let c = (g.y * P.n.x + g.x) * P.n.z + g.z; let xy = (vec2f(g.xy) + 0.5) * P.dx; let b = band(xy); let top = f32(g.z + 1u) * P.dx;
  if (INIT) { if (F[c].w > 0.0 && top < mix(SEA, wave_eta(xy), b)) { spawn(g, c, 8u, b); } return; }
  if (b < 0.55 || top > SEA + 0.25 || F[c].w < 0.5) { return; } let m = count[c]; if (f32(m) >= 5.0 + P.calm || top > wave_eta(xy)) { return; }
  spawn(g, c, 8u - m, 1.0);
}
@compute @workgroup_size(256) fn reset(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x + g.y * 65536u; if (i >= P.maxP) { return; } pos[i].x = vec3f(-1); dead.idx[i] = i; if (i == 0u) { atomicStore(&dead.n, i32(P.maxP)); }
}
