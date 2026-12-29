// Reduce the 3D liquid to its uppermost surface once per sample.
// Shared vertices in adjacent strips reuse the same filtered normal and height.
override WIDTH: f32;
override HEIGHT: f32;

@fragment
fn main(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
  let start = vec3f(pixel.xy / vec2f(WIDTH, HEIGHT) * DOMAIN.xy, 0.68);
  let down = vec3f(0, 0, -1);
  let t = water_march(start, down, 0.0, 0.56, 1.0);
  if (t >= 0.56) {
    return vec4f(0, 0, 0, SEA_LEVEL);
  }
  let p = start + t * down;
  return vec4f(water_normal(p), p.z);
}
