@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read_write> vel: array<vec4f>;
@group(0) @binding(2) var<storage, read> F: array<vec4f>;
@group(0) @binding(3) var<storage, read> fill: array<f32>;
@group(0) @binding(4) var<storage, read> A: array<vec4f>;
@group(0) @binding(5) var<storage, read> R: array<vec2f>;
@compute @workgroup_size(4, 4, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= P.n)) { return; } let st = vec3u(P.n.z, P.n.x * P.n.z, 1u); let c = (g.y * P.n.x + g.x) * P.n.z + g.z;
  var v = vel[c]; var bits = u32(v.w);
  if (all(g >= vec3u(1))) {
    let lr = A[c].w > 0.0;
    for (var a = 0u; a < 3u; a++) {
      let m = c - st[a]; let ll = A[m].w > 0.0; let w = F[c][a];
      if (w == 0.0) { v[a] = 0.0; bits &= ~(1u << a); if (lr || ll) { bits |= 8u << a; } continue; }
      if (!lr && !ll) { continue; }
      var d = 0.0; let edge = g[a] == 1u || g[a] == P.n[a] - 1u;
      if (lr && ll) { d = R[c].x - R[m].x; }
      else if (edge) { d = 0.0; }
      else if (lr) { let f = max(fill[c], 0.52); d = R[c].x / clamp((f - 0.5) / (f - min(fill[m], 0.48)), 0.15, 1.0); }
      else { let f = max(fill[m], 0.52); d = -R[m].x / clamp((f - 0.5) / (f - min(fill[c], 0.48)), 0.15, 1.0); }
      v[a] -= d; bits |= 8u << a;
    }
  }
  vel[c] = vec4f(v.xyz, f32(bits));
}
