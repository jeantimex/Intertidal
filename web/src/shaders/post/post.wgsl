@group(0) @binding(0) var hdr: texture_2d<f32>;
@group(0) @binding(1) var bloom: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
struct Post { res: vec2f, mode: f32, split: f32, slope: f32 }
@group(0) @binding(3) var<uniform> U: Post;
fn beauty(uv: vec2f) -> bool { return U.mode == 0.0 || uv.x < U.split + (0.5 - uv.y) * U.slope * U.res.y / U.res.x; } // split in 0..1
fn tone(c0: vec3f, uv: vec2f) -> vec3f { var c = c0; if (beauty(uv)) { c *= 1.02; c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14); } return pow(clamp(c, vec3f(0), vec3f(1)), vec3f(1.0 / 2.2)); }
fn at(uv: vec2f) -> vec3f { return tone(textureSampleLevel(hdr, smp, uv, 0.0).rgb, uv); }
/// Foam is all small edges: there the smoothing is eased off and the detail that scaling softens is brought back.
fn foam_at(uv: vec2f) -> f32 { return select(0.0, textureSampleLevel(hdr, smp, uv, 0.0).a, beauty(uv)); }
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.299, 0.587, 0.114)); }
@fragment fn main(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let uv = fc.xy / U.res; let px = 1.0 / vec2f(textureDimensions(hdr)); let m = at(uv);
  // Compact FXAA
  let a = lum(at(uv + px * vec2f(-1, -1))); let b = lum(at(uv + px * vec2f(1, -1))); let c = lum(at(uv + px * vec2f(-1, 1))); let d = lum(at(uv + px * vec2f(1, 1))); let lm = lum(m);
  let mn = min(lm, min(min(a, b), min(c, d))); let mx = max(lm, max(max(a, b), max(c, d))); var col = m;
  if (mx - mn > max(0.04, mx * 0.12)) { var dir = vec2f(-((a + b) - (c + d)), (a + c) - (b + d)); dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + 0.03), vec2f(-6), vec2f(6)) * px;
    let r1 = 0.5 * (at(uv + dir * (1.0 / 3.0 - 0.5)) + at(uv + dir * (2.0 / 3.0 - 0.5))); let r2 = r1 * 0.5 + 0.25 * (at(uv - dir * 0.5) + at(uv + dir * 0.5)); let l2 = lum(r2); col = mix(m, select(r2, r1, l2 < mn || l2 > mx), 0.8); }
  let f = foam_at(uv);
  if (f > 0.0) { let near = 0.25 * (at(uv + px * vec2f(-0.8, 0)) + at(uv + px * vec2f(0.8, 0)) + at(uv + px * vec2f(0, -0.8)) + at(uv + px * vec2f(0, 0.8))); let grown = clamp((U.res.x * px.x - 1.0) * 3.0, 0.0, 1.0); // 0 at full resolution, 1 when scaled up from 75% or less
    col = clamp(mix(col, m, 0.45 * f * grown) + (m - near) * (mix(0.35, 1.0, grown) * f), vec3f(0), vec3f(1)); }
  if (beauty(uv)) { col = 1.0 - (1.0 - col) * (1.0 - min(textureSampleLevel(bloom, smp, uv, 0.0).rgb * 0.12, vec3f(1))); }
  let q = uv - 0.5; col *= 1.0 - 0.28 * dot(q, q); let n = fract(sin(dot(fc.xy, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5; return vec4f(col + n / 255.0, 1);
}
