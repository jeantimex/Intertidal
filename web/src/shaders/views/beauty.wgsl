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
        max(vec3f(0.15, 0.24, 0.29) + view.paleTint, vec3f(0.03)),
        vec3f(0.24, 0.29, 0.355) + view.paleTint * 0.4,
        smooth_ramp(0.0, 0.5, thickness),
      ),
      vec3f(0.395, 0.465, 0.575),
      smooth_ramp(0.4, 1.0, thickness),
    );
}

/// Light that falls on foam: from the sky, and from the sun unless it is in shadow (`sunVisibility` 0). Foam itself has
/// next to no colour. What varies is the light: warm on slopes that face the sun, dim and bluish on the others.
fn foam_light(normal: vec3f, sunVisibility: f32) -> vec3f {
  return
    ambient_light(normal) * 0.70 + view.sunColor * (max(dot(normal, view.sunDirection) * 1.0 + 0.02, 0.0)
      * 0.30
      * sunVisibility);
}

/// In the close view a cap reveals the water or deeper layers of foam.
/// Its thin wall reflects the sky at grazing angles and scatters light on the far side.
fn cove_foam(s: Surf, water: vec3f, thickness: f32, sunVisibility: f32) -> vec3f {
  let n = normalize(mix(s.normal, s.sheetNormal, 0.65));
  // A thin film transmits the water colour. Stacked layers and oblique
  // views increase the distance light travels through the foam.
  let density = mix(s.foamDensity, s.foamWide, 0.72);
  // A steep film edge catches light but does not add a layer of bubbles.
  let grazing = 1.0 - smooth_ramp(0.08, 0.52, -dot(s.normal, s.rayDirection));
  // A coarser grid spreads a patch over more pixels, lowering peak density.
  let coarse = smooth_ramp(0.012, 0.020, params.dx);
  let layers = smooth_ramp(0.82, 4.50, density * (1.0 + 0.46 * grazing) * (1.0 + 0.14 * coarse));
  // Thin patches transmit the blue-green water. Deep foam scatters
  // enough light to wash out most of the water tint.
  let film = mix(0.28 + 0.11 * coarse, 0.75, layers) * (0.95 + 0.05 * s.cellHeight);
  let foamAlpha = s.sheetOpacity * film;
  // In rock shadow the thin film picks up less scattered sunlight.
  let exposure = mix(0.68, 1.0, sunVisibility);
  let light = foam_light(n, sunVisibility) * (0.86 * exposure + mix(0.44, 0.92, layers) * grazing + 0.23 * layers);
  let tint = mix(vec3f(0.96, 0.98, 1.03), vec3f(1.10, 1.0, 0.96), smooth_ramp(0.0, 0.75, layers));
  let foamColor = foam_tint(0.40 + 0.91 * thickness) * tint * light;
  return mix(water, foamColor, foamAlpha);
}

// Fine pores share bright walls. Larger caps reflect the sky.
fn packed_foam(s: Surf, water: vec3f, film: vec3f, white: vec3f) -> vec3f {
  let rim = s.pores.x / (1.0 + 0.75 * s.pores.x);
  let core = min(s.pores.y, 1.0) * (1.0 - 0.75 * rim);
  let transmitted = mix(min(water, white), white * 0.62, mix(0.08, 0.64, smoothstep(0.24, 2.5, s.foamWide)));
  let bed = mix(film, transmitted, core * s.sheetOpacity) + white * (0.44 * rim * s.sheetOpacity);
  if (s.dome <= 0.0) {
    return bed;
  }
  let up = normalize(vec3f(0, 0, 1) + 0.6 * s.normal);
  let pixels = s.bubble.w / (s.distance * dot(s.rayDirection, view.forward) * view.pixelSize);
  let cushion = max(bed, white * (0.72 + 0.20 * rim - 0.24 * core));
  let cap = clear_bubble(s.bubble, up, s.rayDirection, water, mix(bed, white, 0.54), pixels, transmitted, cushion);
  return mix(bed, cap, s.dome);
}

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

  // Thin foam is see-through. Its gaps stay clear, so that each speck has an edge.
  // One layer of bubbles never quite hides the water; only a pile does.
  let foamAlpha =
    mix(0.80, 1.0, smooth_ramp(1.2, 2.6, s.foamWide))
      * s.sheetOpacity
      * mix(0.22, 1.0, smooth_ramp(0.0, 0.62, thickness))
      * mix(0.25 + 0.75 * smooth_ramp(0.45, 1.3, s.foamWide), 1.0, smooth_ramp(0.0, 0.22, s.cellHeight));

  let closeFilm = COVE && s.isWater && inside_box(s.position.xy);

  // ---- What lies below: water or rock ----

  if (s.isWater) {
    // Water is dear to shade, so leave it out below foam that hides it. The last argument is a pattern that differs
    // from pixel to pixel (interleaved gradient noise) and hides the few steps taken through the water.
    if (closeFilm || foamAlpha < 0.98 || s.dome > 0.0 || s.pores.y > 0.0) {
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

  // A narrow wet line clings to the rock even between patches of foam.
  if (closeFilm && s.isNear) {
    let line = 1.0 - smooth_ramp(0.001, 0.005, rock_distance(s.position));
    color = mix(color, vec3f(0.61, 0.69, 0.76) * view.skyLight, line * 0.7);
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

    let white = foam_tint(0.65 + 0.35 * thickness) * foam_light(s.sheetNormal, sunVisibility);
    if (closeFilm) {
      return packed_foam(s, color, cove_foam(s, color, thickness, sunVisibility), white);
    }
    let cavity = clamp(0.45 + 0.80 * (foam_height(s.pixel) - 0.0022) / 0.0060, 0.40, 1.0);
    let light = foam_light(s.sheetNormal, sunVisibility);
    let grainLight = mix(mix(0.52, 0.72, smooth_ramp(0.3, 1.5, s.foamWide)), 0.90, s.cellHeight);
    let film = mix(color, foam_tint(thickness) * light * cavity * grainLight, foamAlpha);
    color = packed_foam(s, color, film, white);
  }

  // ---- Haze ----

  // Beyond 3 m the open sea fades into the colour of the horizon.
  if (s.isWater && !inside_box(s.position.xy)) {
    color = mix(color, haze_color(s.rayDirection), 1.0 - exp(-max(s.distance - 3.0, 0.0) * 0.16));
  }
  return color;
}
