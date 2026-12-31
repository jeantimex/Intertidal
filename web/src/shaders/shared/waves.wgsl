/*
 * The incoming sea as a formula: water height and velocity at any point and time. Needs `params`.
 *
 * The solver uses it in a band along two open sides of its box, where it drives the simulated water. The renderer
 * uses it to continue the sea beyond the box. waves.ts prepares the values that depend only on time.
 *
 * The sea is a sum of three kinds of waves:
 *   - two slow sine swells;
 *   - surges, single pulses that arrive one after another on a schedule and do the breaking;
 *   - twelve short sine waves, the chop.
 */

/// Unit vector the waves travel along, seen from above.
const WAVE_DIRECTION = vec2f(-0.42, 0.907);

/// Water depth in metres that the long waves are computed for.
const WAVE_DEPTH = 0.28;

/// Whether tall waves come straight in and curl over on a beach (`useBreakers` in waves.ts).
fn has_breakers() -> bool {
  return params.surge[0].w > 0.0;
}

/// Direction of the long waves. Breakers come straight up the beach.
fn long_wave_direction() -> vec2f {
  return select(WAVE_DIRECTION, vec2f(-0.0998, 0.9950), has_breakers());
}

/// How strongly the formula rules the simulated water at p: 0 inside the inlet, 1 at the open edges of the box. Those
/// are the front (small y) and the right side (large x).
fn wave_band(p: vec2f) -> f32 {
  let front = smooth_ramp(0.24, 0.05, p.y);
  // Breakers run between two walls, so that they are free to curl over all the way to the side.
  return select(max(front, smooth_ramp(DOMAIN.x - 0.20, DOMAIN.x - 0.05, p.x)), front, has_breakers());
}

/// Swells and surges at p. x: height above sea level in metres; y: how fast that height changes, in m/s.
fn long_wave(p: vec2f) -> vec2f {
  // Long waves in shallow water all travel at the same speed, sqrt(g * depth). A wave therefore keeps its shape, and
  // a point further along just sees it later. (1.5, 0.15) is the reference point the schedule in waves.ts refers to.
  let waveSpeed = sqrt(9.81 * WAVE_DEPTH);
  var delay = dot(p - vec2f(1.5, 0.15), long_wave_direction()) / waveSpeed;
  if (has_breakers()) {
    // Their crests are not quite straight, so they break in one place after the other.
    delay += 0.030 * sin(p.x * 3.3 + 0.7) + 0.013 * sin(p.x * 8.1 + 2.0);
  }

  // Two swells with angular frequencies of 5.1 and 8.3 rad/s and amplitudes of 16 and 9 mm. The second component is
  // the derivative of the first with respect to time.
  let phaseA = params.swell.x - delay * 5.1;
  let phaseB = params.swell.y - delay * 8.3;
  var result =
    vec2f(
      0.016 * sin(phaseA) + 0.009 * sin(phaseB),
      0.016 * 5.1 * cos(phaseA) + 0.009 * 8.3 * cos(phaseB),
    ) * params.swell.z;

  for (var i = 0; i < 8; i++) {
    let surge = params.surge[i];
    if (surge.y == 0.0) {
      continue;
    }

    // Time since the surge passed this point, and its duration surge.z.
    let since = surge.x - delay;

    // A leaning surge has a short, steep front and a long back.
    let side = 1.0 + select(surge.w, -surge.w, since < 0.0);

    // A surge is a high sech^2 pulse, the shape of a solitary wave, with a shallow trough before it and another
    // behind. The three components are the pulse, the trough in front and the trough behind, each in its own scaled
    // time.
    let scaled =
      vec3f(
        since / (surge.z * side),
        (since + 2.6 * surge.z) / (1.5 * surge.z),
        (since - 3.0 * surge.z) / (1.6 * surge.z),
      );
    // The clamp keeps cosh from overflowing; the pulse is zero that far out anyway.
    let sech = 1.0 / cosh(clamp(scaled, vec3f(-20), vec3f(20)));
    let heights = vec3f(1.0, -0.30, -0.15) * surge.y;

    // Height, and its time derivative from d/dx sech^2(x) = -2 sech^2(x) tanh(x) and the chain rule.
    result +=
      vec2f(
        dot(heights, sech * sech),
        dot(
          heights * vec3f(1.0 / side, 1.0 / 1.5, 1.0 / 1.6) / surge.z,
          -2.0 * sech * sech * tanh(clamp(scaled, vec3f(-20), vec3f(20))),
        ),
      );
  }
  return result;
}

/// Height of the water surface at p in metres above the bottom of the box: sea level, long waves and chop.
fn wave_height(p: vec2f) -> f32 {
  var height = SEA_LEVEL + long_wave(p).x;
  for (var i = 0; i < 12; i++) {
    height += params.chopState[i].x * cos(dot(params.chopWaves[i].xy, p) + params.chopState[i].y);
  }
  return height;
}

/// Velocity of the water at p in m/s, consistent with the height above.
fn wave_velocity(p: vec3f) -> vec3f {
  let wave = long_wave(p.xy);

  // Horizontal speed under a long wave is the same from the bottom to the surface. Volume conservation gives
  // speed = c * height / (depth + height) for a wave of fixed shape that travels at speed c.
  let speed = sqrt(9.81 * WAVE_DEPTH) * wave.x / (WAVE_DEPTH + wave.x);

  // Vertical speed is that of the surface at the top and falls to zero in proportion to the height above the bottom.
  let relativeHeight = clamp((p.z - (SEA_LEVEL - WAVE_DEPTH)) / (WAVE_DEPTH + wave.x), 0.0, 1.1);
  // In a wave about to break the crest runs faster than the foot. The mean over the depth stays the same.
  let shear = 1.0 + min(2.0 * params.surge[0].w, 1.0) * (1.5 * relativeHeight * relativeHeight - 0.5);
  var result = vec3f(long_wave_direction() * (speed * shear), wave.y * relativeHeight);

  // Short waves: water moves in circles that shrink with depth as exp(k * z) (deep-water theory). Above the surface
  // the value at the surface is used, or the exponential would grow without limit.
  let depth = min(p.z - SEA_LEVEL - wave.x, 0.0);
  for (var i = 0; i < 12; i++) {
    let chop = params.chopWaves[i];
    let phase = dot(chop.xy, p.xy) + params.chopState[i].y;
    let orbitSpeed = params.chopState[i].x * chop.w * exp(chop.z * depth);
    result += vec3f(chop.xy / chop.z * orbitSpeed * cos(phase), orbitSpeed * sin(phase));
  }
  return result;
}

/// Speed in m/s, along the wave direction, of the current that keeps the sea level steady. `lift` is the shortfall in
/// metres (level.wgsl).
fn sea_current(lift: f32) -> f32 {
  return clamp(lift * 8.0, -0.4, 0.6);
}

/// Share of the wave formula that the water takes over within `dt` seconds: gentle at the inner end of the band, all of
/// it at the outer end. Scaling with dt makes the result independent of the length of a step.
fn wave_blend(band: f32, dt: f32) -> f32 {
  return max(band * min(dt * 60.0, 1.0), smooth_ramp(0.9, 1.0, band));
}
