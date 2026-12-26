@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var rockT: texture_2d<f32>;
struct Out { @location(0) n: vec4f, @location(1) t: vec4f }
@fragment fn main(@builtin(position) fc: vec4f) -> Out {
  let d = ray(fc.xy); let tr = textureLoad(rockT, vec2i(fc.xy), 0).r; let far = min(tr, 40.0); var t = water_march(V.eye, d, 0.03, far, 1.0); t = min(t, sea_t(V.eye, d, far));
  if (t >= far) { return Out(vec4f(0), vec4f(tr, 0, 0, 1)); } let n = water_n(V.eye + d * t); return Out(vec4f(normalize(mix(n, vec3f(0, 0, 1), step2(2.5, 9.0, t))), 1), vec4f(t, 0, 0, 1)); // distant waves are smaller than a pixel
}
