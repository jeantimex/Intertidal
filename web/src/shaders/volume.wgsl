@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> acc: array<u32>;
@group(0) @binding(2) var<storage, read> count: array<u32>;
@group(0) @binding(3) var<storage, read_write> wet: array<f32>;
@group(0) @binding(4) var tex: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(4, 4, 4) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= P.wn)) { return; } let c = (g.y * P.wn.x + g.x) * P.wn.z + g.z; let base = P.fn_.x * P.fn_.y;
  var w = wet[c] * exp(-P.dt / 9.0); if (P.step == 0u) { let p = vec3f(g) * 2.0 * P.dx; w = 0.95 * step2(0.27, 0.10, p.z - SEA + 0.12 * fbm(p * 5.0, 3)); }
  var m = 0u; for (var i = 0u; i < 8u; i++) { let q = g * 2u + vec3u(i & 1u, (i >> 1u) & 1u, i >> 2u); if (all(q < P.n)) { m += count[(q.y * P.n.x + q.x) * P.n.z + q.z]; } }
  if (m > 1u) { w = 1.0; } wet[c] = w;
  let cm = P.dx * 200.0; // cell edge in cm
  textureStore(tex, g, vec4f(f32(acc[base + c]) / (cm * cm * cm) * 1.6e6 / f32(P.maxD), w, 0.0, 0.0));
}
