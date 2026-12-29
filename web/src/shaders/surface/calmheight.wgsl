/*
 * Reads the height of a nearly calm sea. calmsea.wgsl works it out.
 *
 * Used where the surface is built (resolve.wgsl) and where foam is seated on it (foam.wgsl, domes.wgsl). The file that
 * uses it declares `calmSea`.
 */

/// Height of the calm sea at p, in metres above the bottom of the box, `ahead` seconds after the last step.
///
/// A quadratic B-spline over the nearest 3 x 3 cells. Its slope has no jumps, which reflections would show as a grid.
fn calm_height(p: vec2f, ahead: f32) -> f32 {
  let place = clamp(p * params.invDx, vec2f(1), vec2f(params.gridSize.xy) - 1.01);
  let cell = vec2u(place);
  let f = place - vec2f(cell) - 0.5; // from the middle of the cell, -0.5 to 0.5
  let weights = array(0.5 * (0.5 - f) * (0.5 - f), 0.75 - f * f, 0.5 * (0.5 + f) * (0.5 + f));

  var height = 0.0;
  for (var i = 0u; i < 9u; i++) {
    let offset = vec2u(i % 3u, i / 3u);
    let other = cell + offset - 1u;
    let sea = calmSea[other.y * params.gridSize.x + other.x];
    height += (sea.x + sea.y * ahead) * weights[offset.x].x * weights[offset.y].y;
  }
  return SEA_LEVEL + height;
}

/// Put foam on the calm sea, and keep bubbles below it. The particles of the water float a little higher or lower than
/// the sea that is drawn. Foam far from it, such as on a rock, stays where it is.
fn seat_on_calm_sea(position: vec3f, isBubble: bool) -> vec3f {
  if (params.calmShare <= 0.0) {
    return position;
  }
  let height = calm_height(position.xy, params.displayOffset);
  let away = height - position.z;
  let shift = select(away, min(away - 0.002, 0.0), isBubble);
  return position + vec3f(0, 0, shift * params.calmShare * smooth_ramp(0.06, 0.03, abs(away)));
}
