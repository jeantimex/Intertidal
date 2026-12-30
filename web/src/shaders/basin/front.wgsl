/*
 * The nearest surface at each pixel. The foam passes of the sea need it, to put foam on the water and to hide what is
 * behind something else (specks.wgsl, pits.wgsl).
 *
 * Output: the normal of the water, with 0 in w where there is none, and otherwise 1 plus the share of direct sun that gets
 * there; the distance from the eye.
 */

struct Front {
  @location(0) normal: vec4f,
  @location(1) distance: f32,
}

@fragment
fn main(@builtin(position) pixel: vec4f) -> Front {
  let place = pixel.xy / shot.resolution * vec2f(2, -2) + vec2f(-1, 1);
  let direction =
    normalize(shot.forward + shot.tanHalfHeight * (place.x * shot.aspect * shot.right + place.y * shot.up));
  let solid = min(hit_steel(shot.eye, direction, FAR).distance, hit_ground(shot.eye, direction));
  let water = hit_water(shot.eye, direction, solid, false, 0.0);
  if (water >= solid) {
    return Front(vec4f(0), solid);
  }
  let p = shot.eye + direction * water;
  let sun = select(1.0, 0.0, hit_steel(p, SUN, FAR).distance < FAR);
  return Front(vec4f(water_normal(p), 1.0 + sun), water);
}
