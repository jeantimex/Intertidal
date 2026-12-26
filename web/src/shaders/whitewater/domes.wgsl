// Bubbles large enough to see: real spheres resting on the water. The water in front hides the part below the waterline, and the
// depth buffer sorts out neighbours, so what is left are packed caps. Output: normal, and twice the radius in pixels plus one (whole part) with how milky the bubble is (fraction).
struct Dif { x: vec3f, life: f32, v: vec3f, bits: u32 }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> dif: array<Dif>;
@group(0) @binding(2) var<storage, read> domes: array<u32>;
@group(0) @binding(3) var depthT: texture_2d<f32>;
struct VO { @builtin(position) pos: vec4f, @location(0) @interpolate(flat) ball: vec4f, @location(1) @interpolate(flat) milk: f32 } // centre from the eye, radius
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO {
  var o: VO; o.pos = vec4f(2, 2, 2, 1); let q = dif[domes[ii]]; var r = dome_radius(q.bits >> 2u, q.life); let p = project(q.x);
  if (p.z < 0.1 || any(p.xy < vec2f(0)) || any(p.xy >= V.res)) { return o; }
  // Seat it on the surface that is drawn, which the particle itself only follows to within a cell or so.
  let d = ray(p.xy); let t = textureLoad(depthT, vec2i(p.xy), 0).r; let s = V.eye + d * t; r *= (1.0 - step2(0.6 * P.dx, 1.8 * P.dx, abs(s.z - q.x.z))) * (1.0 - step2(0.03, 0.06, distance(s, q.x))); let px = r / (p.z * V.px); if (px < 0.7) { return o; }
  let k = vec2f(max(px, 2.0), 0); let far = vec2f(V.res) - 1.0; // sink it along the slope of the water around it
  let ax = clamp(p.xy + k.xy, vec2f(0), far); let ay = clamp(p.xy + k.yx, vec2f(0), far);
  let ex = ray(ax) * textureLoad(depthT, vec2i(ax), 0).r - d * t; let ey = ray(ay) * textureLoad(depthT, vec2i(ay), 0).r - d * t;
  var up = vec3f(0, 0, 1); if (max(length(ex), length(ey)) < 6.0 * r) { let c0 = cross(ex, ey); up = normalize(c0 * -sign(dot(c0, d)) + 1e-12); }
  let c = s - up * (0.22 * r); let m = project(c); let uv = vec2f(f32(vi & 1u), f32(vi >> 1u)) * 2.0 - 1.0;
  o.ball = vec4f(c - V.eye, r); o.milk = hash1((q.bits >> 2u) ^ 0x77a1u); o.pos = vec4f((m.xy + uv * (px * 1.08 + 1.0)) / V.res * vec2f(2, -2) + vec2f(-1, 1), 0.5, 1.0); return o;
}
struct Out { @location(0) n: vec4f, @builtin(frag_depth) z: f32 }
@fragment fn fs(i: VO) -> Out {
  let d = ray(i.pos.xy); let c = i.ball.xyz; let r = i.ball.w; let b = dot(c, d); let h = r * r - (dot(c, c) - b * b); if (h <= 0.0) { discard; }
  let t = b - sqrt(h); let w = textureLoad(depthT, vec2i(i.pos.xy), 0).r; if (t > w) { discard; }
  return Out(vec4f((d * t - c) / r, 1.0 + floor(min(2.0 * r / (t * V.px), 100.0)) + 0.9 * i.milk), t / 60.0);
}
