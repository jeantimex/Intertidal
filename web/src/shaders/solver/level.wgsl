// Mean inner sea level -> slow current that keeps the inlet topped up.
struct State { lift: f32, level: f32, a: f32, b: f32 }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> fill: array<f32>;
@group(0) @binding(2) var<storage, read> solid: array<f32>;
@group(0) @binding(3) var<storage, read_write> S: State;
@compute @workgroup_size(1) fn main() {
  var sum = 0.0; var n = 0.0;
  for (var i = 0u; i < 60u; i++) {
    let p = vec2f(1.0 + f32(i % 10u) * 0.08, 0.32 + f32(i / 10u) * 0.09); let c = vec2u(p * P.invDx); let o = (c.y * P.n.x + c.x) * P.n.z;
    if (band(p) > 0.0 || solid[o + u32(0.27 * P.invDx)] < 0.0) { continue; }
    var k = u32(0.70 * P.invDx); while (k > 2u && fill[o + k] < 0.5) { k--; }
    sum += (f32(k) + 1.0) * P.dx; n += 1.0;
  }
  let level = sum / max(n, 1.0); S.level = level; S.lift = clamp(S.lift + (SEA - level - S.lift) * min(P.dt / 0.45, 1.0), -0.2, 0.2);
}
