/*
 * Clay view: shape only. Rock, water and foam are one grey material without colour, transparency or reflections,
 * which makes flaws in the reconstructed surface easy to spot. Numbers were tuned by eye.
 */

/// Grey shade of a pixel.
fn view_clay(s: Surf) -> vec3f {
  if (COVE) {
    // Isolate the whitewater. Keep the rock as a faint landmark and leave
    // clear water black so the holes in the film remain visible.
    let background = select(s.clayShade * 0.027, 0.0, s.isWater);
    let mask = max(s.sheetOpacity, s.dome);
    if (mask == 0.0) {
      return vec3f(background);
    }
    let light = clay_light(s.foamNormal);
    let film = 0.24 * mix(1.0, light, 0.94);
    let cap = 0.36 * light;
    return vec3f(mix(background, mix(film, cap, s.dome) * foam_contact(s), mask));
  }
  // Rock comes ready-made from rock.wgsl. Foam on it is mixed in as a lighter grey.
  if (!s.isWater) {
    return vec3f(mix(s.clayShade, 0.5 * (0.6 + 0.4 * s.occlusion), s.foamOpacity));
  }

  // Occlusion of the water by itself: look 1.7 voxels out along the normal. In a hollow there is water close to that
  // point too, so the field is lower there and the hollow gets darker. Outside the simulated box there is no field to
  // ask.
  let occlusion =
    select(
      1.0,
      clamp(
        0.45 + 0.55 * smooth_ramp(-0.05, WATER_LEVEL_SET, water_field(s.position + s.normal * 1.7 * params.voxel)),
        0.3,
        1.0,
      ),
      inside_box(s.position.xy),
    );

  // Foam and bubbles are lighter than water. The light is a soft one from above and a lamp at the upper left, the
  // same as for the rock and the droplets.
  return vec3f(mix(0.30, 0.56, max(s.foamOpacity, s.dome)) * occlusion * clay_light(s.foamNormal));
}
