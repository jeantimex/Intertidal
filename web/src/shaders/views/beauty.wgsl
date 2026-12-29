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

/// How bright a bubble of the close-up foam is at this pixel, where 1 is the mean of white foam.
///
/// All of them are clear shells that shine where the ray grazes their wall. The finest are so small that this averages
/// out to an even white. A wider one shows as a grey dot with a bright far edge.
fn bubble_shade(s: Surf) -> f32 {
  let fabric = 0.71 + 0.66 * s.bump + 0.48 * smooth_ramp(0.05, 0.55, s.rim);
  let shell = 0.46 + 0.50 * smooth_ramp(0.25, 0.85, s.rim) + 0.95 * smooth_ramp(0.30, 0.95, s.bump);
  return clamp(mix(fabric, shell, s.clear), 0.35, 1.7);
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
  // A fine bubble shows the darker layer underneath through its centre.
  // The longer path along the wall scatters light back towards the eye.
  let facing = clamp(dot(s.foamNormal, -s.rayDirection), 0.0, 1.0);
  let edgeCell = 1.0 - smooth_ramp(0.31, 0.95, facing);
  let arcCell = smooth_ramp(-0.36, 0.68, dot(s.foamNormal, view.up));
  let wallLight = 0.28 + 0.28 * layers + edgeCell * (0.26 + 2.70 * arcCell);
  let ambient = view.foamTint * ambient_light(s.normal);
  let cellColor = ambient * vec3f(0.89, 0.78, 0.80) * wallLight * exposure;
  let body = mix(water, foamColor, foamAlpha);
  let cells = mix(water, cellColor, (0.56 + 0.37 * layers) * s.sheetOpacity);
  // Keep the walls visible against deep foam and where they meet a large cap.
  let contrast = mix(0.77, 0.85, layers) + 0.15 * s.collar;
  var color = mix(body, cells, contrast * s.resolved) * foam_contact(s);
  if (s.dome > 0.0) {
    // The middle of a cap looks through to the water. Along its edge
    // the longer path through the film restores some of the foam colour.
    let edge = 1.0 - smooth_ramp(0.16, 0.69, facing);
    let large = smooth_ramp(0.00085, 0.00185, s.bubbleRadius);
    let scatter = mix(0.13, 0.52, layers) + 0.10 * large;
    let wall = mix(scatter, 0.75, edge);
    // The film below the cap diffuses the transmitted colour.
    let opacity = 0.95 - 0.10 * large * (1.0 - edge);
    let backing = mix(water, ambient * 0.180, s.sheetOpacity * opacity);
    let diffuse = mix(foamColor, ambient * 0.80, 0.90);
    // The foot of the cap picks up scattered light from the surrounding cells.
    let foot = 1.0 - smooth_ramp(dome_sink(), 0.77, dot(s.foamNormal, s.normal));
    let through = mix(backing, diffuse, foamAlpha * (wall * 0.19 + 0.26 * foot * facing));
    let rim = schlick(facing, 0.02);
    let reflected = reflect(s.rayDirection, s.foamNormal);
    // Reflect diffuse sky only. A direct solar reflection repeats a bright dot on every cap.
    let sky = ambient_light(reflected);
    let arc = max(dot(s.foamNormal, normalize(view.up - view.right * 0.24)), 0.0);
    let arcLight = mix(1.53, 2.65, large) * edge * arc * arc;
    let shell = mix(through, sky, rim) + foamColor * arcLight;
    color = mix(color, shell, s.dome);
  }
  return color;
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

  // A big bubble is a window: it has pushed the fine foam aside, so water shows through it.
  let window = smooth_ramp(0.5e-3, 1.0e-3, s.bubbleRadius) * s.dome;

  // Thin foam is see-through. Its gaps stay clear, so that each speck has an edge.
  // One layer of bubbles never quite hides the water; only a pile does.
  var foamAlpha =
    mix(0.80, 1.0, smooth_ramp(1.2, 2.6, s.foamWide))
      * s.sheetOpacity
      * mix(0.22, 1.0, smooth_ramp(0.0, 0.62, thickness))
      * mix(0.25 + 0.75 * smooth_ramp(0.45, 1.3, s.foamWide), 1.0, smooth_ramp(0.0, 0.22, s.cellHeight));

  // Close up, foam is a film of clear bubbles. Through their middles the water shows, or in thicker foam the bubbles
  // below, which hide it.
  let depthOfFoam = smooth_ramp(0.8, 10.0, mix(s.foamDensity, s.foamWide, 0.88));
  // The finest ones are too small and too many to look through. A wider one is clear on top and dense at its wall.
  let clearTop = s.clear * (1.0 - smooth_ramp(0.10, 0.60, s.rim));
  let walls = 1.0 + mix(1.1, 0.1, depthOfFoam) * (s.rim - 0.2);
  let tops = 1.0 - mix(0.65, 0.35, depthOfFoam) * clearTop;
  let cellAlpha = s.film * clamp(mix(0.36, 0.92, depthOfFoam) * mix(0.85, 1.0, s.isCell) * walls * tops, 0.0, 1.0);
  foamAlpha = mix(foamAlpha, cellAlpha, s.resolved) * (1.0 - 0.9 * window);

  // A thin film always transmits some light, even under dense foam.
  let closeFilm = COVE && s.isWater && inside_box(s.position.xy);

  // ---- What lies below: water or rock ----

  if (s.isWater) {
    // Water is dear to shade, so leave it out below foam that hides it. The last argument is a pattern that differs
    // from pixel to pixel (interleaved gradient noise) and hides the few steps taken through the water.
    if (closeFilm || foamAlpha < 0.98) {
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

    if (closeFilm) {
      return cove_foam(s, color, thickness, sunVisibility);
    }

    // Low spots between higher foam get less light.
    let cavity = clamp(0.45 + 0.80 * (foam_height(s.pixel) - 0.0022) / 0.0060, 0.40, 1.0);

    // The fine foam: colour, light, cavities, and brighter tops of its tiny bubbles.
    color =
      mix(
        color,
        foam_tint(mix(thickness, 0.05 + 0.80 * thickness * mix(0.75, 1.15, depthOfFoam), s.resolved))
          * foam_light(s.sheetNormal, sunVisibility)
          * mix(cavity, 1.0, 0.6 * s.resolved)
          * mix(
            mix(mix(0.52, 0.72, smooth_ramp(0.3, 1.5, s.foamWide)), 0.90, s.cellHeight),
            bubble_shade(s),
            s.resolved,
          ),
        foamAlpha,
      );

    // ---- A visible bubble ----

    if (s.bubbleRadius > 0.0) {
      // A large bubble is a clear, flat dome in the foam. Through it the dark water shows, a little dimmed by the fine
      // bubbles around. Only its thin wall is seen, where the ray grazes it.
      let toEye = -s.rayDirection;
      let facing = max(dot(s.foamNormal, toEye), 0.0);

      // The highlight along the far edge is a narrow band that swells towards the rim and dies away on the near side, so
      // it never closes to a solid ring. It mirrors the bright sky behind the bubble, wherever the sun is. On small
      // bubbles it takes up more of the wall, or it would be thinner than a pixel.
      let pixels = s.bubbleRadius / (s.distance * view.pixelSize);
      let graze = smooth_ramp(mix(0.12, 0.34, smooth_ramp(3.0, 14.0, pixels)), 0.80, 1.0 - facing);
      let farSide = smooth_ramp(-0.15, 0.65, dot(s.foamNormal, view.up));
      let band = graze * mix(0.15, 1.0, farSide);

      // The wall itself is a little milky, more so among other bubbles, and there is a faint line around the foot, where
      // the film is thick.
      let foot = 1.0 - smooth_ramp(dome_sink(), dome_sink() + 0.12, dot(s.foamNormal, s.normal));
      let crowd = smooth_ramp(0.05, 0.85, 1.0 - exp(-s.foamWide * 0.8));
      let milk = mix(0.02, 0.07, crowd);
      let wall = (milk + (1.0 - milk) * max(0.8 * band, 0.25 * foot)) * select(1.0, 0.5, COVE);
      color =
        mix(
          color * mix(1.0, 0.68, crowd * s.dome),
          foam_tint(0.45 + 0.55 * crowd)
            * foam_light(normalize(s.foamNormal + s.normal), sunVisibility)
            * (1.0 + 1.5 * band),
          wall * mix(0.6, 1.0, crowd),
        );

      // Add the reflection of the sky. The sun itself is left out: its glint would sit in the middle of every bubble.
      color +=
        sky_color(reflect(s.rayDirection, s.foamNormal)) * (select(0.8, 0.34, COVE)
          * schlick(facing, 0.04)
          * (1.0 - wall)
          * s.dome);
    }
  }

  // ---- Haze ----

  // Beyond 3 m the open sea fades into the colour of the horizon.
  if (s.isWater && !inside_box(s.position.xy)) {
    color = mix(color, haze_color(s.rayDirection), 1.0 - exp(-max(s.distance - 3.0, 0.0) * 0.16));
  }
  return color;
}
