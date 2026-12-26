// Pressure system with cut-cell rock faces and a ghost-fluid free surface. Active cells go to red/black lists.
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> vel: array<vec4f>;
@group(0) @binding(2) var<storage, read> F: array<vec4f>;
@group(0) @binding(3) var<storage, read> fill: array<f32>;
@group(0) @binding(4) var<storage, read> count: array<u32>;
@group(0) @binding(5) var<storage, read_write> A: array<vec4f>;       // couplings to -x -y -z neighbours, 1/diagonal
@group(0) @binding(6) var<storage, read_write> R: array<vec2f>;       // pressure, right-hand side
@group(0) @binding(7) var<storage, read_write> list: array<u32>;
@group(0) @binding(8) var<storage, read_write> cnt: array<atomic<u32>, 4>;
fn wsum(c: u32, st: vec3u) -> f32 { return dot(F[c].xyz, vec3f(1)) + F[c + st.x].x + F[c + st.y].y + F[c + st.z].z; }
fn inner(g: vec3u) -> bool { return all(g >= vec3u(1)) && all(g < P.n - 1u); }
/// 0 air, 1 liquid, 2 solid
fn kind(g: vec3u, c: u32, st: vec3u) -> u32 { if (!inner(g)) { return 2u; } if (wsum(c, st) == 0.0) { return 2u; } return select(0u, 1u, count[c] > 0u || fill[c] > 0.85); }
@compute @workgroup_size(4, 4, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= P.n)) { return; } let st = vec3u(P.n.z, P.n.x * P.n.z, 1u); let c = (g.y * P.n.x + g.x) * P.n.z + g.z;
  A[c] = vec4f(0); let old = R[c].x; R[c] = vec2f(0);
  if (kind(g, c, st) != 1u) { return; }
  var low = vec3f(0); var diag = 0.0; var div = 0.0; var inside = true; let fc = max(fill[c], 0.52);
  for (var a = 0u; a < 3u; a++) {
    var e = vec3u(0); e[a] = 1u; let s = st[a]; let w0 = F[c][a]; let w1 = F[c + s][a];
    div += w1 * vel[c + s][a] - w0 * vel[c][a];
    let k0 = kind(g - e, c - s, st); let k1 = kind(g + e, c + s, st);
    if (k0 == 1u) { diag += w0; low[a] = w0; } else if (k0 == 0u) { inside = false; diag += w0 / clamp((fc - 0.5) / (fc - min(fill[c - s], 0.48)), 0.15, 1.0); }
    if (k1 == 1u) { diag += w1; } else if (k1 == 0u) { inside = false; diag += w1 / clamp((fc - 0.5) / (fc - min(fill[c + s], 0.48)), 0.15, 1.0); }
  }
  if (diag < 1e-4) { return; }
  var r = -div;
  if (inside) { let o = F[c].w; let e = select(max(f32(count[c]) / (PPC * max(o, 0.3)) - 1.35, 0.0), fill[c] - 1.0, o > 0.99); r += clamp(0.35 * e, -0.03, 0.20) * P.dx / P.dt; }
  A[c] = vec4f(low, 1.0 / diag); R[c] = vec2f(old, r);
  let col = (g.x + g.y + g.z) & 1u; let half = arrayLength(&list) / 2u; let i = atomicAdd(&cnt[col], 1u); list[col * half + i] = c;
}
