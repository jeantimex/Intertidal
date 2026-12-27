/*
 * Beauty view: the finished picture, with wet and dry rock, water, foam, bubbles and haze in the distance.
 *
 * Colours are linear light. The panel can change several of them: view.foamTint multiplies the colour of foam, and
 * view.paleTint is what a picked water colour adds to pale things (0 at the default). Numbers were tuned by eye.
 */

/// Colour of foam by thickness, from 0 to 1. A film takes on the colour of the water below. A pile scatters light so
/// many times that it turns white.
fn foam_tint(thickness: f32) -> vec3f {
  return
    view.foamTint * mix(
      mix(
        max(vec3f(0.13, 0.33, 0.37) + view.paleTint, vec3f(0.03)),
        vec3f(0.30, 0.42, 0.46) + view.paleTint * 0.4,
        smooth_ramp(0.0, 0.5, thickness),
      ),
      vec3f(0.40, 0.435, 0.47),
      smooth_ramp(0.4, 1.0, thickness),
    );
}

/// How much of a bubble's wall mirrors the sky, by the cosine between its normal and the view (Fresnel's equations).
///
/// A bubble is air inside a denser film, so its index of refraction is below 1: 0.8. Light that meets the wall at an
/// angle whose sine is above 0.8 cannot enter at all, and everything is reflected. That makes a clear, dark middle and a
/// bright ring around it. Packed together, the rings are what looks white in foam.
fn bubble_ring(facing: f32) -> f32 {
  const INDEX = 0.8;
  let passing = 1.0 - (1.0 - facing * facing) / (INDEX * INDEX);
  if (passing <= 0.0) {
    return 1.0;
  }
  let inside = sqrt(passing);
  let across = (facing - INDEX * inside) / (facing + INDEX * inside);
  let along = (INDEX * facing - inside) / (INDEX * facing + inside);
  return 0.5 * (across * across + along * along);
}

/// Light that falls on foam: from the sky, and from the sun unless it is in shadow (`sunVisibility` 0). Foam itself has
/// next to no colour. What varies is the light: warm on slopes that face the sun, dim and bluish on the others.
fn foam_light(normal: vec3f, sunVisibility: f32) -> vec3f {
  return
    ambient_light(normal) * 0.70 + view.sunColor * (max(dot(normal, view.sunDirection) * 1.0 + 0.02, 0.0)
      * 0.30
      * sunVisibility);
}

/// Colour of a pixel in the Beauty view, built up from back to front: water or rock, fine foam, bubbles, haze.
fn view_beauty(s: Surf) -> vec3f {
  var color = vec3f(0);

  // ---- How thick the foam is ----

  // Fine foam is itself made of tiny bubbles, with thin gaps between them. Inside a thick raft they matter less.
  let grain = mix(0.55 + 0.75 * s.cellHeight, 1.0, 0.5 * smooth_ramp(0.4, 1.4, s.foamWide));

  // Thickness from 0 to 1: what lies along the ray and around it. More foam adds less and less, as in Beer's law.
  let thickness =
    (1.0 - exp(-(0.65 * s.foamDensity + 0.7 * s.foamWide) * 0.26 * grain)) * (0.35 + 0.65 * (1.0 - exp(
      -s.foamWide * 0.9,
    )));

  // A big bubble is a window: it has pushed the fine foam aside, so water shows dimly through its middle.
  let facingEye = max(-dot(s.foamNormal, s.rayDirection), 0.0);
  let window = smooth_ramp(1.0e-3, 1.9e-3, s.bubbleRadius) * smooth_ramp(0.35, 0.75, facingEye) * s.dome;

  // Thin foam is see-through. Its gaps stay clear, so that each speck has an edge.
  // One layer of bubbles never quite hides the water; only a pile does.
  var foamAlpha =
    mix(0.80, 1.0, smooth_ramp(1.2, 2.6, s.foamWide))
      * (1.0 - 0.75 * window)
      * s.sheetOpacity
      * mix(0.22, 1.0, smooth_ramp(0.0, 0.62, thickness))
      * mix(0.25 + 0.75 * smooth_ramp(0.45, 1.3, s.foamWide), 1.0, smooth_ramp(0.0, 0.22, s.cellHeight));

  // Close up, foam is a film of clear bubbles. Through their middles the water shows, or in thicker foam the bubbles
  // below, which hide it.
  let depthOfFoam = smooth_ramp(0.6, 3.4, s.foamDensity);
  let gapAlpha = mix(0.10, 0.62, depthOfFoam);
  let bubbleAlpha = mix(mix(0.20, 0.60, depthOfFoam), mix(0.70, 0.96, depthOfFoam), s.ring);
  let cellAlpha = mix(gapAlpha * s.film, bubbleAlpha, s.isCell);
  foamAlpha = mix(foamAlpha, cellAlpha * (1.0 - 0.6 * window), s.resolved);

  // ---- What lies below: water or rock ----

  if (s.isWater) {
    // Water is dear to shade, so leave it out below foam that hides it. The last argument is a pattern that differs
    // from pixel to pixel (interleaved gradient noise) and hides the few steps taken through the water.
    if (foamAlpha < 0.98) {
      color =
        shade_water(
          s.position,
          s.normal,
          s.rayDirection,
          s.distance,
          fract(52.98 * fract(dot(s.fragCoord, vec2f(0.0671, 0.00584)))),
        );
    }
  } else {
    // Blend dry and wet rock by the wetness just in front of it. The offset in alpha makes wet patches ragged.
    let dry = textureLoad(dryTexture, s.pixel, 0).rgb;
    let wet = textureLoad(wetTexture, s.pixel, 0);
    var wetness = 0.0;
    if (s.isNear) {
      wetness = smooth_ramp(0.12, 0.55, volume_at(s.position - s.rayDirection * 0.008).g + wet.a);
    }
    color = mix(dry, wet.rgb, wetness);
  }

  // ---- Foam ----

  if (s.foamOpacity > 0.0) {
    // Shadow of the rock, never quite black, because light also spreads inside foam. The start is 8 mm above the
    // surface.
    let sunVisibility =
      select(
        1.0,
        mix(0.18, 1.0, rock_shadow(s.position + select(vec3f(0, 0, 1), s.normal, s.isWater) * 0.008)),
        s.isNear,
      );

    // Low spots between higher foam get less light.
    let cavity = clamp(0.45 + 0.80 * (foam_height(s.pixel) - 0.0022) / 0.0060, 0.40, 1.0);

    // The fine foam: colour, light, cavities, and brighter tops of its tiny bubbles.
    color =
      mix(
        color,
        foam_tint(mix(thickness, 0.30 + 0.75 * thickness, s.resolved))
          * foam_light(s.sheetNormal, sunVisibility)
          * mix(cavity, 1.0, 0.6 * s.resolved)
          * mix(
            mix(mix(0.62, 0.84, smooth_ramp(0.3, 1.5, s.foamWide)), 1.06, s.cellHeight),
            0.66 + 0.34 * s.ring,
            s.resolved,
          ),
        foamAlpha,
      );

    // ---- A visible bubble ----

    if (s.bubbleRadius > 0.0) {
      // A bubble is a thin shell, clear in the middle and denser towards the rim. Alone it is nearly invisible. In a
      // crowd the many walls add up to white.
      let toEye = -s.rayDirection;
      let facing = max(dot(s.foamNormal, toEye), 0.0);
      let rim = 1.0 - facing;
      let ring = bubble_ring(facing);
      let crowd = smooth_ramp(0.05, 0.85, 1.0 - exp(-s.foamWide * 0.8));
      let filmOpacity = clamp(mix(mix(0.04, 0.35, ring), mix(0.08, 0.80, ring), crowd), 0.0, 0.92);

      // The foot of a bubble is dark: little light reaches the crease between it and its neighbours.
      let upward = smooth_ramp(-0.35, 0.75, s.foamNormal.z);
      let whiteness = 0.30 + 0.55 * crowd;
      color =
        mix(
          color * mix(1.0, mix(mix(0.72, 0.40, crowd), 1.0, upward) * (1.0 - 0.45 * window), s.dome),
          foam_tint(whiteness) * foam_light(s.foamNormal, sunVisibility) * mix(0.30, 1.0, upward),
          filmOpacity,
        );

      // Sunlight that enters the bubble gathers on the wall opposite the sun and makes a soft bright spot there.
      let innerGlow = pow(max(dot(normalize(s.foamNormal - 1.6 * toEye * facing), -view.sunDirection), 0.0), 6.0);

      // Light also collects in the thick film at the foot of the bubble, on the side towards the viewer: a bright arc
      // along the lower edge, below a dark middle.
      let lowerRim = smooth_ramp(0.10, 0.55, rim) * smooth_ramp(0.15, 0.75, -dot(s.foamNormal, view.up));

      // Add the reflection of the sky, the sharp highlight of the sun (capped), and that inner glow.
      color +=
        (sky_color(reflect(s.rayDirection, s.foamNormal)) * (1.3 * schlick(facing, 0.05) * (1.0 - 0.6 * window))
          + min(view.sunColor * (sunVisibility * 0.05 * ggx(s.foamNormal, toEye, view.sunDirection, 0.09)), vec3f(4.0))
          + view.sunColor * view.foamTint * vec3f(0.55, 0.8, 0.85) * (0.03 * sunVisibility * innerGlow * (1.0 - window))
          + foam_light(vec3f(0, 0, 1), sunVisibility) * view.foamTint * (0.55 * lowerRim)) * s.dome;
    }
  }

  // ---- Haze ----

  // Beyond 3 m the open sea fades into the colour of the horizon.
  if (s.isWater && !inside_box(s.position.xy)) {
    color = mix(color, haze_color(s.rayDirection), 1.0 - exp(-max(s.distance - 3.0, 0.0) * 0.16));
  }
  return color;
}
