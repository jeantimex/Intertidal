// The bake and the refracted ray must agree on which stone is on top.
struct Pebble {
  height: f32,
  gap: f32,
  key: u32,
}

fn pebble_bed(p: vec2f) -> Pebble {
  let grid = p * vec2f(42, 48);
  let cell = vec2i(floor(grid));
  var top = 0.0;
  var second = 0.0;
  var key = 0u;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let id = cell + vec2i(x, y);
      let seed = hash3(id.x, id.y, 31);
      let rnd = vec4f((vec4u(seed) >> vec4u(0, 8, 16, 24)) & vec4u(255)) / 255.0;
      let d = grid - vec2f(id) - mix(vec2f(0.07), vec2f(0.93), rnd.xy);
      let r2 = dot(d, d) + (rnd.w - 0.5) * 1.15 * d.x * d.y;
      let h = 0.32 + 0.68 * rnd.z - r2 * 1.35;
      second = max(second, min(top, h));
      if (h > top) {
        top = h;
        key = seed;
      }
    }
  }
  // Leave the wave inlet deep and slope up towards the sheltered shallows.
  let shelf = smoothstep(0.16, 0.63, p.y) * smooth_ramp(0.68, 0.28, abs(p.x - 1.03));
  let base = 0.096 + 0.121 * shelf + 0.028 * noise(vec3f(p * 5.0, 0));
  return Pebble(base + 0.021 * sqrt(top), top - second, key);
}
