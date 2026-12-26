struct Dif { x: vec3f, life: f32, v: vec3f, bits: u32 }
@group(0) @binding(0) var<storage, read> dif: array<Dif>;
@group(0) @binding(1) var<storage, read> list: array<u32>;
@group(0) @binding(2) var depthT: texture_2d<f32>;
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) za: vec2f, @location(2) @interpolate(flat) col: vec3f }
fn sprite(vi: u32, ii: u32, points: bool) -> VO {
  let q = dif[list[ii]]; let p = project(q.x); let uv = vec2f(f32(vi & 1u), f32(vi >> 1u)) * 2.0 - 1.0; let bub = (q.bits & 3u) == 2u; var o: VO; let h = hash1(q.bits >> 2u);
  let r = max(V.foamR * (0.6 + 0.8 * h) / (p.z * V.px), 0.75); let rr = select(r, max(r * 0.35, 0.8), points);
  o.uv = uv; o.pos = vec4f((p.xy + uv * rr) / V.res * vec2f(2, -2) + vec2f(-1, 1), 0.5, 1.0); if (p.z < 0.1) { o.pos = vec4f(2, 2, 2, 1); }
  let a = 0.62 * min(q.life * 2.1, 1.0) * select(1.0, 0.55, bub); o.za = vec2f(p.z, a);
  o.col = select(mix(vec3f(0.02, 0.55, 0.60), vec3f(0.75, 1.0, 0.95), min(q.life * 0.5, 1.0)), vec3f(0.016, 0.18, 0.68), bub) * 0.30; return o;
}
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO { return sprite(vi, ii, false); }
@vertex fn vs_points(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO { return sprite(vi, ii, true); }
@fragment fn fs(i: VO) -> @location(0) vec4f { // additive coverage
  let k = 1.0 - dot(i.uv, i.uv); if (k <= 0.0) { discard; } let t = textureLoad(depthT, vec2i(i.pos.xy), 0).r * dot(ray(i.pos.xy), V.fwd); let dz = i.za.x - t;
  return vec4f(k * k * i.za.y * select(select(1.0, 0.0, dz < -0.03), exp(-(dz - V.foamR * 4.0) * 150.0), dz > V.foamR * 4.0), 0, 0, 1);
}
@fragment fn points(i: VO) -> @location(0) vec4f { if (mode_at(i.pos.xy) != 2.0) { discard; } let t = textureLoad(depthT, vec2i(i.pos.xy), 0).r * dot(ray(i.pos.xy), V.fwd); if (dot(i.uv, i.uv) > 1.0 || i.za.x > t + 0.25) { discard; } return vec4f(i.col, 0); }
