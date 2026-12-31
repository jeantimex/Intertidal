/*
 * Stand-ins for stage.wgsl, for scenes that fill the picture and go on to the horizon. They do nothing, and the compiler
 * removes them together with everything that depends on DIORAMA.
 */

/// Whether the scene is a block cut out of the world.
const DIORAMA = false;

// Its sides. Never used without a block.
const WATER_FRONT = 0.0;
const WATER_RIGHT = 0.0;
const BLOCK_FRONT = 0.0;
const BLOCK_LEFT = 0.0;
const LAMP = vec3f(0);

fn tower_hit(origin: vec3f, direction: vec3f, maxDistance: f32) -> f32 {
  return maxDistance;
}

fn tower_shadow(p: vec3f) -> f32 {
  return 1.0;
}

fn on_tower(p: vec3f) -> bool {
  return false;
}

fn tower_color(p: vec3f, direction: vec3f) -> vec4f {
  return vec4f(0);
}

fn table_hit(origin: vec3f, direction: vec3f) -> f32 {
  return 1e4;
}

fn surroundings(d: vec3f) -> vec3f {
  return sky_color(d);
}

fn fill_light(n: vec3f) -> vec3f {
  return ambient_light(n);
}

fn lantern_beam(direction: vec3f, maxDistance: f32) -> vec3f {
  return vec3f(0);
}

fn lantern_light(p: vec3f, n: vec3f) -> vec3f {
  return vec3f(0);
}

fn window_light(p: vec3f, n: vec3f) -> vec3f {
  return vec3f(0);
}
