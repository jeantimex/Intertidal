/// The field whose zero marks the surface: rock distance, density of the simulated water, or height above the open
/// sea.
fn mesh_field(p: vec3f, isWater: bool) -> f32 {
  if (!isWater) {
    return rock_distance(p);
  }
  if (inside_box(p.xy)) {
    return water_field(p);
  }
  return p.z - wave_height(p.xy);
}

/// Colour of a pixel in the Mesh view: flat shaded faces with lines along their edges.
fn view_mesh(s: Surf) -> vec3f {
  // Neither rock nor water: a dark background.
  if (s.hasRock == 0.0 && !s.isWater) {
    return vec3f(0.012, 0.016, 0.022);
  }

  return wireframe(s.position, s.normal, s.rayDirection, view.pixelSize * s.distance, s.isWater).rgb;
}
