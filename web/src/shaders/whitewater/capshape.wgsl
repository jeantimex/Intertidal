// Height as a fraction of the rim diameter. Keep tiny caps low and
// the footprint fixed: sink = (r² - h²) / (r² + h²) for a spherical cap.
fn cap_sink(radius: f32) -> f32 {
  let ratio = mix(1.0 / 3.0, 0.56, smoothstep(0.0014, 0.0032, radius));
  return (1.0 - ratio * ratio) / (1.0 + ratio * ratio);
}
