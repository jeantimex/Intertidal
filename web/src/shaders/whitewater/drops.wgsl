struct Drop { x: vec3f, r: f32, v: vec3f, id: u32 }
@group(0) @binding(0) var<storage, read> drops: array<Drop>;
@group(0) @binding(1) var depthT: texture_2d<f32>;
struct VO { @builtin(position) pos: vec4f, @location(0) q: vec2f, @location(1) @interpolate(flat) axis: vec2f, @location(2) @interpolate(flat) s: vec4f, @location(3) @interpolate(flat) id: u32, @location(4) @interpolate(flat) dim: f32 } // dim: drops thinner than a pixel are fainter instead
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  let d = drops[ii]; let p = project(d.x); let k = 1.0 / (p.z * V.px); let h = hash1(d.id ^ 77u); let real = d.r * V.dropR * k * (0.45 + 0.75 * h * h); let r = max(real, 0.5);
  let mv = vec2f(dot(d.v, V.right), -dot(d.v, V.up)) * 0.0014 * k; let l = length(mv); let ax = select(vec2f(1, 0), mv / l, l > 1e-3); let hl = l * 0.5;
  let uv = vec2f(f32(vi & 1u), f32(vi >> 1u)) * 2.0 - 1.0; let q = uv * vec2f(r + hl + 1.0, r + 1.0); var o: VO; o.q = q; o.axis = ax; o.s = vec4f(r, hl, p.z, length(d.v)); o.dim = min(real * 2.0, 1.0); o.id = d.id;
  o.pos = vec4f((p.xy + ax * q.x + vec2f(-ax.y, ax.x) * q.y) / V.res * vec2f(2, -2) + vec2f(-1, 1), 0.5, 1); if (p.z < 0.1) { o.pos = vec4f(2, 2, 2, 1); } return o;
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  let r = i.s.x; let hl = i.s.y; let w = sqrt(max((r + 0.4) * (r + 0.4) - i.q.y * i.q.y, 0.0)); let e = max(hl, 0.5);
  let blur = clamp((min(i.q.x + w, e) - max(i.q.x - w, -e)) / (2.0 * e), 0.0, 1.0); // share of the exposure for which the moving drop covers this pixel
  let q = vec2f(i.q.x - clamp(i.q.x, -hl, hl), i.q.y); let cov = clamp(r - length(q) + 0.5, 0.0, 1.0); let dir = ray(i.pos.xy);
  if (cov <= 0.0 || i.s.z > textureLoad(depthT, vec2i(i.pos.xy), 0).r * dot(dir, V.fwd) + 0.002) { discard; }
  let touch = 0.25 + 0.75 * step2(-0.001, 0.008, textureLoad(depthT, vec2i(i.pos.xy), 0).r * dot(dir, V.fwd) - i.s.z); // melts into the water it falls on
  let m = q / r; let nz = sqrt(max(1.0 - dot(m, m), 0.0)); let s = i.axis * m.x + vec2f(-i.axis.y, i.axis.x) * m.y; let n = normalize(V.right * s.x - V.up * s.y - V.fwd * nz);
  let mode = mode_at(i.pos.xy); if (mode >= 3.0) { discard; }
  if (mode == 1.0) { return vec4f(vec3f(0.62 * (0.50 + 0.22 * n.z + 0.62 * max(dot(n, normalize(vec3f(-0.55, -0.25, 0.80))), 0.0))), cov); }
  if (mode == 2.0) { return vec4f(mix(vec3f(1.0, 0.30, 0.04), vec3f(1.0, 0.92, 0.55), clamp(i.s.w / 3.0, 0.0, 1.0)) * (0.35 + 0.65 * nz), cov); }
  let up = step2(-0.2, 0.9, -n.z); let h9 = hash1(i.id ^ 9u); let gl = min(ggx(n, -dir, V.sunDir, 0.2) * 0.10 + 0.05 * pow(hash1(i.id ^ 5u), 6.0), 1.5);
  let c = vec3f(0.62, 0.72, 0.78) * (0.34 + 0.42 * up * up + 0.35 * h9 * h9 * h9) * (0.4 * V.skyLight + 0.6 * V.sunIn) + V.sun * gl + vec3f(0.5, 0.58, 0.66) * schlick(nz, 0.03) * 0.25 * V.skyLight;
  return vec4f(c, cov * blur * i.dim * touch * (0.55 - 0.25 * nz));
}
