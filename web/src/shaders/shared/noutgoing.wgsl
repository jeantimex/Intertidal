/*
 * Stand-in for outgoing.wgsl in scenes whose open sea only knows incoming waves.
 */

fn sea_surface(p: vec2f) -> f32 {
  return wave_height(p);
}

fn sea_velocity(p: vec3f) -> vec3f {
  return wave_velocity(p);
}
