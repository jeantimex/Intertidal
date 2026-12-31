/*
 * Finds the water in front of each pixel: distance and normal, for all later passes.
 *
 * When:   while rendering, right after the rock pass, as one full-screen triangle.
 * Input:  rockDepthTexture. Uses water.wgsl for the search. Output: two textures, normal and depth.
 */

/// Distance along each pixel's ray to the rock, metres. Very large where there is none.
@group(0) @binding(1) var rockDepthTexture: texture_2d<f32>;

/// Results.
struct Out {
  @location(0) n: vec4f, // normal of the water; w = 1 where water is in front, 0 elsewhere
  @location(1) t: vec4f, // x: distance to the nearest surface, water or rock
}

/// Look for water along one pixel's ray.
@fragment
fn main(@builtin(position) pixel: vec4f) -> Out {
  let rayDir = pixel_ray(pixel.xy);

  // Search only up to the rock, and at most 40 m. Beyond that everything fades into haze.
  let rockDistance = textureLoad(rockDepthTexture, vec2i(pixel.xy), 0).r;
  let limit = min(rockDistance, 40.0);

  // The nearer of simulated water and open sea.
  var t = water_march(view.eye, rayDir, 0.03, limit, 1.0);
  let sea = open_sea_hit(view.eye, rayDir, limit);
  t = min(t, sea);
  if (t >= limit) {
    return Out(vec4f(0), vec4f(rockDistance, 0, 0, 1));
  }

  // Between 2.5 and 9 m the normal turns upright: distant waves are smaller than a pixel and would only flicker.
  let hit = view.eye + rayDir * t;
  var n: vec3f;
  if (t == sea) {
    n = sea_normal(hit.xy);
  } else {
    n = water_normal(hit);
  }
  if (DIORAMA) {
    // The whole block is far away on purpose, and seen from above, so its waves do not flicker. Where it is cut, water
    // looks like glass.
    let face = cut_face(hit);
    return Out(vec4f(select(n, face, any(face != vec3f(0))), 1), vec4f(t, 0, 0, 1));
  }
  return Out(vec4f(normalize(mix(n, vec3f(0, 0, 1), smooth_ramp(2.5, 9.0, t))), 1), vec4f(t, 0, 0, 1));
}
