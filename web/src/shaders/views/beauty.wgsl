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
    fill_light(normal) * 0.70 + view.sunColor * (max(dot(normal, view.sunDirection) * 1.0 + 0.02, 0.0)
      * 0.30
      * sunVisibility);
}

/// The same for threads of fine foam. Light spreads inside, so they are bright on all sides.
fn light_on_threads(normal: vec3f, sunVisibility: f32) -> vec3f {
  return
    fill_light(normal) * 0.80 + view.sunColor * ((0.16 + 0.34 * max(
      dot(normal, view.sunDirection),
      0.0,
    )) * sunVisibility);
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

/// The table under the miniature, `empty`, with the faint mirror image of the block in its varnish.
fn mirror_table(direction: vec3f, empty: vec3f) -> vec3f {
  let distance = table_hit(view.eye, direction);
  if (distance > 1e3) {
    return empty;
  }
  let origin = view.eye + direction * distance;
  if (origin.z < -0.001) {
    return empty;
  }
  let up = vec3f(direction.xy, -direction.z);
  let rock = rock_hit_coarse(origin, up, 0.0, 6.0);
  let water = water_march(origin, up, 0.0, rock, 1.0);
  let nearest = min(rock, water);
  if (nearest >= 6.0) {
    return empty;
  }

  // Water glows with the light scattered in it. Rock seen from below lies in its own shadow.
  var color = view.scatter / view.absorb * 0.30;
  if (rock <= water) {
    color = rock_color_coarse(origin + up * rock) * 0.45;
  }
  // The varnish is not smooth: the higher something stands, the more its image is blurred, until it is gone. What the block hides
  // of the room is missing from the mirror image.
  let share = schlick(up.z, 0.04) * smooth_ramp(0.85, 0.0, up.z * nearest);
  return max(empty + (color - vec3f(0.36, 0.32, 0.28) * view.skyLight) * share * 0.8, empty * 0.4);
}

/// Colour of a pixel in the Beauty view, built up from back to front: water or rock, fine foam, bubbles, haze.
fn view_beauty(s: Surf) -> vec3f {
  var color = vec3f(0);
  // 1 where the water is only a film on a beach.
  let onSand = sand_film(s.position);

  // The turning lamp. It moves all the time, so it cannot be part of the kept picture of the rock. The table lies behind
  // everything that the earlier passes know.
  var visible = s.distance;
  var lamp = vec3f(0);
  if (DIORAMA && view.night > 0.0) {
    var normal = vec3f(0, 0, 1);
    if (s.isWater) {
      normal = s.normal;
    } else if (s.isNear) {
      normal = rock_normal(s.position, 0.007);
    } else {
      visible = table_hit(view.eye, s.rayDirection);
    }
    if (visible < 1e3) {
      lamp = lantern_light(view.eye + s.rayDirection * visible, normal);
    }
  }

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
    if (closeFilm || foamAlpha < 0.98 || DIORAMA || onSand > 0.0 || s.dome > 0.0 || s.pores.y > 0.0) {
      color =
        shade_water(
          s.position,
          s.normal,
          s.rayDirection,
          s.distance,
          fract(52.98 * fract(dot(s.fragCoord, vec2f(0.0671, 0.00584)))),
        );
      if (DIORAMA) {
        let toLamp = normalize(LAMP - s.position);
        let glint = ggx(s.normal, -s.rayDirection, toLamp, 0.16) * schlick(dot(s.normal, -s.rayDirection), 0.02);
        color += lamp * (view.scatter / view.absorb * 0.55 + min(glint * 1.5, 1.2));
      }
    }
  } else {
    // Blend dry and wet rock by the wetness just in front of it. The offset in alpha makes wet patches ragged.
    let kept = textureLoad(dryTexture, s.pixel, 0);
    let dry = kept.rgb;
    let wet = textureLoad(wetTexture, s.pixel, 0);
    var wetness = 0.0;
    var film = 0.0;
    if (s.isNear) {
      let stored = volume_at(s.position - s.rayDirection * 0.008).g;
      wetness = smooth_ramp(0.12, 0.55, stored + wet.a);
      if (DIORAMA && sand_share(s.position) > 0.5) {
        // Time since the last wave, in seconds. The sand dries in patches, and from the top down: near the sea, water rises
        // from below and keeps it damp.
        let sinceWave = -9.0 * log(max(stored, 1e-3));
        let drying = sinceWave * mix(0.22, 1.0, smooth_ramp(0.37, 0.47, s.position.z)) + 7.0 * wet.a;
        // The cut sides of the block stay dry.
        let onTop = smooth_ramp(0.012, 0.004, sand_height(s.position.xy) - s.position.z);
        wetness = 0.96 * smooth_ramp(6.2, 0.8, drying) * onTop;
        film = smooth_ramp(3.2, 0.2, sinceWave) * onTop;
      }
    }
    color = mix(dry, wet.rgb, wetness);
    if (film > 0.0) {
      // Right after a wave, water still stands between the grains and mirrors the room.
      let level = normalize(rock_normal(s.position, 0.02) + 0.05 * noise(s.position * 60.0));
      color += surroundings(reflect(s.rayDirection, level)) * (film * 0.9 * schlick(-dot(level, s.rayDirection), 0.03));
    }
    if (DIORAMA && !s.isNear) {
      color = mirror_table(s.rayDirection, dry);
    }
    if (DIORAMA) {
      // The colour of the surface is that of the kept picture without the tint of the light in the room.
      let tone = dry / max(view.skyLight, vec3f(0.01));
      color += lamp * kept.a * (1.0 - 0.45 * wetness) * tone / max(dot(tone, vec3f(0.3, 0.6, 0.1)), 1e-4);
    }
  }

  // A narrow wet line clings to the rock even between patches of foam.
  if (closeFilm && s.isNear) {
    let line = 1.0 - smooth_ramp(0.001, 0.005, rock_distance(s.position));
    color = mix(color, vec3f(0.61, 0.69, 0.76) * view.skyLight, line * 0.7);
  }

  // ---- Foam ----

  if (s.foamOpacity > 0.0) {
    // A film is flat, see waterlook.wgsl.
    let sheetNormal = normalize(mix(s.sheetNormal, vec3f(0, 0, 1), 0.75 * onSand));
    // Shadow of the rock, never quite black, because light also spreads inside foam. The start is 8 mm above the
    // surface, and more on a beach, or the sand itself would shade the foam that runs out on it.
    let sunVisibility =
      select(
        1.0,
        mix(
          0.18,
          1.0,
          rock_shadow(s.position + select(vec3f(0, 0, 1), s.normal, s.isWater) * 0.008 + vec3f(0, 0, 0.024 * onSand)),
        ),
        s.isNear,
      );

    let white = foam_tint(0.65 + 0.35 * thickness) * foam_light(sheetNormal, sunVisibility);
    if (DIORAMA) {
      // Fine foam is white all through. Only a thin veil lets the water show.
      let relief = clamp(0.62 + 0.55 * (foam_height(s.pixel) - 0.0020) / 0.0050, 0.55, 1.12);
      let threads = foam_tint(1.0) * (light_on_threads(sheetNormal, sunVisibility) + 0.8 * lamp) * (0.88 * relief);
      return mix(color, threads, 0.96 * s.sheetOpacity) + lantern_beam(s.rayDirection, visible);
    }
    if (closeFilm) {
      return packed_foam(s, color, cove_foam(s, color, thickness, sunVisibility), white);
    }
    let cavity = clamp(0.45 + 0.80 * (foam_height(s.pixel) - 0.0022) / 0.0060, 0.40, 1.0);
    let light = foam_light(sheetNormal, sunVisibility);
    let grainLight = mix(mix(0.52, 0.72, smooth_ramp(0.3, 1.5, s.foamWide)), 0.90, s.cellHeight);
    // Between bubbles that lie on sand there is no dark water, only the sand. So thin foam there is clear instead of dark.
    let warmth = mix(vec3f(1), vec3f(1.12, 1.07, 0.93), onSand); // light that comes back from the sand
    let shading = mix(cavity * grainLight, 0.80, onSand);
    let sheetAlpha = foamAlpha * mix(1.0, smooth_ramp(0.42, 0.85, cavity), onSand);
    let film = mix(color, foam_tint(thickness) * light * shading * warmth, sheetAlpha);
    color = packed_foam(s, color, film, white);
  }

  // ---- Haze ----

  if (DIORAMA) {
    return color + lantern_beam(s.rayDirection, visible);
  }

  // Beyond 3 m the open sea fades into the colour of the horizon.
  if (s.isWater && !inside_box(s.position.xy)) {
    color = mix(color, haze_color(s.rayDirection), 1.0 - exp(-max(s.distance - 3.0, 0.0) * 0.16));
  }
  return color;
}
