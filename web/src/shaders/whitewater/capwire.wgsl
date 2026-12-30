// A cap is analytic. Project a triangular lattice onto its curved surface,
// keeping only the outline when the triangles are smaller than a few pixels.
fn cap_wire(bubble: vec4f, surface: vec3f, pixels: f32) -> f32 {
  let up = normalize(vec3f(0, 0, 1) + 0.6 * surface);
  let x = normalize(cross(vec3f(0, 1, 0), up));
  let sink = cap_sink(bubble.w);
  let p = vec2f(dot(bubble.xyz, x), dot(bubble.xyz, cross(up, x))) / sqrt(1.0 - sink * sink);
  let grid = vec3f(p.y, 0.866 * p.x + 0.5 * p.y, 0.866 * p.x - 0.5 * p.y) * 2.0;
  let d = abs(grid - round(grid));
  let edge = min(d.x, min(d.y, d.z)) * 0.5 * pixels;
  let line = (1.0 - smoothstep(0.0, 1.0, edge)) * smoothstep(5.0, 10.0, pixels);
  let rim = 1.0 - smoothstep(0.0, 1.25, (1.0 - length(p)) * pixels);
  return max(line, rim * smoothstep(0.6, 2.5, pixels));
}
