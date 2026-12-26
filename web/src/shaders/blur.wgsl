override AXIS: u32 = 0u;
override BRIGHT: bool = false;
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
@fragment fn main(@builtin(position) fc: vec4f) -> @location(0) vec4f { // 9-tap Gaussian
  let n = vec2f(textureDimensions(src)); let st = select(vec2f(0, 1), vec2f(1, 0), AXIS == 0u) / n; var s = vec4f(0); var w = 0.0;
  for (var i = -4; i <= 4; i++) { let k = exp(-f32(i * i) / 7.0); s += textureSampleLevel(src, smp, fc.xy / n + st * f32(i), 0.0) * k; w += k; } return s / w;
}
@fragment fn down(@builtin(position) fc: vec4f) -> @location(0) vec4f { // 4x4 box, optionally keeping only highlights
  let n = vec2f(textureDimensions(src)); var s = vec4f(0);
  for (var i = 0; i < 4; i++) { let c = textureSampleLevel(src, smp, (fc.xy * 4.0 - 2.0 + vec2f(f32(i & 1), f32(i >> 1)) * 2.0 + 1.0) / n, 0.0); s += select(c, max(c - 1.0, vec4f(0)), BRIGHT); } return s * 0.25;
}
