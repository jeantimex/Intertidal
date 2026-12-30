// Wall and centre of a pore, with edges at least a pixel wide.
fn pore_light(d: f32, size: f32) -> vec2f {
  let width = clamp(1.2 / max(size, 1.0), 0.44, 0.78);
  let pores = 1.0 - smoothstep(0.15, 0.94, d);
  let rim = 1.0 - smoothstep(0.0, width, abs(d - 0.96));
  return vec2f(rim, pores) * smoothstep(0.85, 2.1, size);
}

fn cap_flecks(place: vec2f, pixelWidth: f32, backing: f32) -> vec2f {
  // Small cells in the film travel with the cap. Lose the pores at a distance.
  let cell = 0.00125;
  let p = place / cell;
  let tile = vec2i(floor(p));
  let seed = hash3(tile.x, tile.y, 13);
  let centre = 0.30 + 0.40 * vec2f(hash1(seed), hash1(seed + 1u));
  let r = mix(0.16, 0.38, hash1(seed + 2u));
  let dist = length(fract(p) - centre) / r;
  let resolve = smoothstep(1.0, 3.5, cell / pixelWidth);
  return
    vec2f(1.0 - smoothstep(0.0, 0.48, abs(dist - 1.0)), 0.68 * (1.0 - smoothstep(0.1, 1.0, dist))) * backing * resolve;
}
