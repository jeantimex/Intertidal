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

  let mesh = wireframe(s.position, s.normal, s.rayDirection, view.pixelSize * s.distance, s.isWater);
  if (!s.isWater || s.foamOpacity <= 0.0) {
    return mesh.rgb;
  }
  var line = mesh.a;
  if (s.dome > 0.0) {
    let pixels = s.bubble.w / (s.distance * dot(s.rayDirection, view.forward) * view.pixelSize);
    line = mix(line, cap_wire(s.bubble, s.normal, pixels), s.dome);
  }
  let white = mix(0.25 * clay_light(s.foamNormal), 1.0, line);
  return mix(mesh.rgb, vec3f(white), s.foamOpacity);
}
