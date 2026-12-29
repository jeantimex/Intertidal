/*
 * Where the ice of Glacier is hollow, and where it is clear. Shared by its shape (glacier.wgsl) and its look (ice.wgsl).
 *
 * This file has no entry point and needs common.wgsl. Lengths are in metres.
 */

/// Distance to the wall of the cave: negative inside it. A pointed vault that narrows and sinks towards its far end.
fn cave_distance(p: vec3f) -> f32 {
  // 0 at the mouth, 1 at the end. In front of the mouth the vault goes on, so that it cuts through the whole cliff.
  let depth = (p.y - 0.98) / 0.78;
  let taper = sqrt(max(1.0 - max(depth, 0.0) * max(depth, 0.0), 0.0004));
  let halfWidth = 0.215 * mix(0.45, 1.0, taper);
  let top = 0.50 * taper;

  // The axis bends to the left on its way in, and the vault leans.
  let above = max(p.z - 0.30, 0.0);
  let across = p.x - 0.83 + 0.16 * depth * depth - 0.16 * above + 0.022 * noise(p * vec3f(5.0, 5.0, 3.0));

  // Between an ellipse and a tent: the exponent makes the arch pointed.
  let shape = pow(pow(abs(across) / halfWidth, 1.7) + pow(above / top, 1.7), 1.0 / 1.7);
  return max((shape - 1.0) * halfWidth * 0.8, (depth - 1.0) * 0.78);
}

/// Clefts that split the ice from the top down. x: distance to the nearest wall of one, negative inside; y: number of
/// the slab of ice between two clefts.
fn cleft(p: vec3f) -> vec2f {
  let spacing = 0.23;
  let u = (p.x * 0.93 + p.y * 0.37 + 0.045 * noise(p * vec3f(3.0, 3.0, 1.5)) + 0.012 * noise(p * 14.0)) / spacing;
  let slab = floor(u);
  let random = hash3(i32(slab), 17, 3);

  // Wide at the top, closed further down. Some clefts are missing.
  let open = 0.034 * hash1(random) * smooth_ramp(0.30, 0.75, hash1(random ^ 0x51u));
  let halfWidth = open * smooth_ramp(0.42, 1.05, p.z) - 0.002;
  let offset = 0.5 + 0.5 * (hash1(random ^ 0x9du) - 0.5);
  return vec2f(abs(u - slab - offset) * spacing - halfWidth, slab + step(offset, u - slab));
}

/// How weathered the ice is: 0 for clear ice, 1 for a white crust full of air.
///
/// Sun and wind turn the outside white. Ice stays clear where it broke off lately, where waves wash it, in clefts and in
/// the cave.
fn ice_crust(p: vec3f) -> f32 {
  let streaks = fbm(vec3f(p.xy * 3.4, p.z * 1.0) + 5.0, 3);
  let ragged = 0.03 * noise(p * 17.0);
  var clear = 0.85 * smooth_ramp(0.10, 0.40, streaks);
  clear = max(clear, smooth_ramp(0.075, 0.005, cave_distance(p) + ragged));
  clear = max(clear, 0.8 * smooth_ramp(0.030, 0.004, cleft(p).x + 0.3 * ragged));
  clear = max(clear, 0.75 * smooth_ramp(0.44, 0.36, p.z + 0.10 * noise(vec3f(p.xy * 5.0, 1.0)) + 2.0 * ragged));
  return 1.0 - clear;
}

/// Height within the yearly layers of the ice, in metres. They were level once and got bent by its flow.
fn ice_layer(p: vec3f) -> f32 {
  return p.z + 0.16 * p.x + 0.05 * noise(p * 2.7);
}

/// Fine cracks: 1 in the middle of one, 0 away from it. They run mostly downwards and only show in places.
fn ice_crack(p: vec3f) -> f32 {
  let line = abs(noise(p * vec3f(8.0, 8.0, 3.2) + 21.0));
  return smooth_ramp(0.028, 0.004, line) * smooth_ramp(-0.12, 0.18, noise(p * 6.0 + 33.0));
}
