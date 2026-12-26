struct Dif { x: vec3f, life: f32, v: vec3f, bits: u32 }
@group(0) @binding(0) var<storage, read> dif: array<Dif>;
@group(0) @binding(1) var<storage, read> list: array<u32>;
@group(0) @binding(2) var depthT: texture_2d<f32>;
const SOFT = 2.6; // specks are drawn wide and faint, so that neighbours melt together into sheets with round edges
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) za: vec3f, @location(2) @interpolate(flat) col: vec3f }
fn sprite(vi: u32, ii: u32, points: bool) -> VO {
  let q = dif[list[ii]]; let p = project(q.x); let uv = vec2f(f32(vi & 1u), f32(vi >> 1u)) * 2.0 - 1.0; let bub = (q.bits & 3u) == 2u; var o: VO; let h = hash1(q.bits >> 2u);
  o.pos = vec4f(2, 2, 2, 1); if (p.z < 0.1 || any(p.xy < vec2f(-40)) || any(p.xy > V.res + 40.0)) { return o; } // off screen
  if (!points && all(p.xy >= vec2f(0)) && all(p.xy < V.res)) { // hidden behind a wave or too deep to show
    let r = V.foamR * SOFT; if (p.z - textureLoad(depthT, vec2i(p.xy), 0).r * dot(ray(p.xy), V.fwd) > 4.0 * V.foamR + 0.03 + r) { return o; }
  }
  let r = max(V.foamR * SOFT * (0.7 + 0.6 * h) / (p.z * V.px), 1.0); let rr = select(r, max(r * 0.35 / SOFT, 0.8), points);
  o.uv = uv; o.pos = vec4f((p.xy + uv * rr) / V.res * vec2f(2, -2) + vec2f(-1, 1), 0.5, 1.0);
  let a = 0.62 * V.cover * min(q.life * 2.1, 1.0) * select(1.0, 0.55, bub); o.za = vec3f(p.z, a, 0.45 + 0.55 * fract(h * 57.0)); // depth, opacity, height of its bubble
  o.col = select(mix(vec3f(0.02, 0.55, 0.60), vec3f(0.75, 1.0, 0.95), min(q.life * 0.5, 1.0)), vec3f(0.016, 0.18, 0.68), bub) * 0.30; return o;
}
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO { return sprite(vi, ii, false); }
@vertex fn vs_points(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VO { return sprite(vi, ii, true); }
@fragment fn fs(i: VO) -> @location(0) vec4f { // red: coverage, added up into a sheet; alpha: the speck itself as a tiny crisp bubble, highest wins
  let k = 1.0 - dot(i.uv, i.uv); if (k <= 0.0) { discard; } let t = textureLoad(depthT, vec2i(i.pos.xy), 0).r * dot(ray(i.pos.xy), V.fwd); let dz = i.za.x - t;
  let seen = select(select(1.0, 0.0, dz < -0.03), exp(-(dz - V.foamR * 4.0) * 150.0), dz > V.foamR * 4.0);
  let c = 1.0 - dot(i.uv, i.uv) * (SOFT / 1.15) * (SOFT / 1.15);
  return vec4f(0.58 * k * k * i.za.y * seen, 0, 0, sqrt(max(c, 0.0)) * i.za.z * min(i.za.y * 1.8, 1.0) * seen);
}
@fragment fn points(i: VO) -> @location(0) vec4f { if (mode_at(i.pos.xy) != 2.0) { discard; } let t = textureLoad(depthT, vec2i(i.pos.xy), 0).r * dot(ray(i.pos.xy), V.fwd); if (dot(i.uv, i.uv) > 1.0 || i.za.x > t + 0.25) { discard; } return vec4f(i.col, 0); }
