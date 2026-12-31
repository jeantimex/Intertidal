/*
 * Stands in for sand.wgsl in scenes without a beach.
 */

fn sand_share(p: vec3f) -> f32 {
  return 0.0;
}

fn sand_height(p: vec2f) -> f32 {
  return 0.0;
}

fn sand_film(p: vec3f) -> f32 {
  return 0.0;
}

fn sand_albedo(p: vec3f) -> vec3f {
  return vec3f(0);
}

fn stone_albedo(p: vec3f, basalt: vec3f) -> vec3f {
  return basalt;
}

/// Nothing grows on this rock. See sandbar.wgsl.
fn moss_cover(p: vec3f, up: f32, hollow: f32) -> vec4f {
  return vec4f(0);
}
