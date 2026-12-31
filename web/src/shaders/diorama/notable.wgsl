/*
 * Stand-in for table.wgsl: outdoors, a ray that hits nothing sees the sky.
 */

fn stage_backdrop(direction: vec3f, pixel: vec2f) -> vec4f {
  return vec4f(backdrop(direction), 0.0);
}
