/*
 * Final shading of a frame, once per pixel: collects what is known about the visible surface and hands it to a view.
 *
 * Every view lives in its own file and only sees a `Surf`, so changing one view cannot break another. With the
 * comparison split, pixels left of the line show Beauty and pixels right of it the chosen view.
 *
 * Input: the textures of the earlier passes (see surf.wgsl). Output: linear colour for post.wgsl, with the amount of
 * foam in alpha. Single droplets are drawn on top afterwards. Numbers without an explanation were tuned by eye.
 */

/// Share of the see-through film in foam that is too far away to show its bubbles. The rest is an even white sheet.
const FAR_FILM = 0.9;

/// Builds the `Surf` for one pixel and lets the view in charge turn it into a colour.
@fragment
fn main(@builtin(position) fragCoord: vec4f) -> @location(0) vec4f {
  // ---- The visible surface: water if there is any, else rock or background ----

  let pixel = vec2i(fragCoord.xy);
  let rayDirection = pixel_ray(fragCoord.xy);
  let waterNormal = textureLoad(normalTexture, pixel, 0);
  let isWater = waterNormal.w > 0.5;
  let rockDistance = textureLoad(rockDepthTexture, pixel, 0).r;
  let misc = textureLoad(miscTexture, pixel, 0);
  var surfaceDistance = rockDistance;
  if (isWater) {
    surfaceDistance = textureLoad(depthTexture, pixel, 0).r;
  }
  let position = view.eye + rayDirection * surfaceDistance;
  let normal = waterNormal.xyz;
  let isNear = surfaceDistance < 30.0;

  // ---- Fine foam ----

  let foam = textureLoad(foamTexture, pixel, 0);
  let foamDensity = foam.r;
  let foamWide = textureSampleLevel(foamWideTexture, linearSampler, fragCoord.xy / view.resolution, 0.0).r;
  var opacity = 0.0;
  var edgeNoise = 1.0;
  var foamNormal = normal;
  if (COVE && isNear && inside_box(position.xy)) {
    // Bridge small gaps in a patch, but cap the broad contribution so
    // a stretched channel can still expose water.
    let bridge = smooth_ramp(0.78, 1.55, foamWide);
    let layer = mix(foamDensity, min(foamWide, 1.42), 0.43 + 0.22 * bridge);
    let specks = smooth_ramp(0.72, 0.94, foam.a) * smooth_ramp(0.34, 0.73, foamWide);
    opacity = max(smooth_ramp(0.71, 0.99, layer), specks) * select(0.12, 1.0, isWater);
  } else if (isNear && foamDensity > 0.02) {
    // One sheet where foam is dense. As it thins, holes open where the specks have drifted apart, and the last of it
    // is a faint film. The noise makes the edges of the holes irregular.
    edgeNoise = 1.0 + 0.22 * noise(position * 210.0) + 0.12 * noise(position * 520.0);
    let sheet = smooth_ramp(0.45, 1.30, foamWide);
    let specks = smooth_ramp(0.28, 0.72, foamDensity * edgeNoise);

    // Foam left behind on rock is thinner than foam on water.
    opacity = mix(specks, 1.0, sheet) * select(0.6, 1.0, isWater);
  }

  // Outside the simulated box there are no foam particles. Paint a drifting net of foam streaks instead. It matches
  // the foam that the simulation lets in from the open sea (`lace` in emit.wgsl), so the border does not show.
  if (isWater && !inside_box(position.xy)) {
    // Drifts with the waves at 0.45 m/s and changes slowly over time.
    let p = vec3f(position.xy - WAVE_DIRECTION * 0.45 * view.time, view.time * 0.05) * 5.0;
    let warped = p + noise(p * 1.3) * 0.7;

    // 1 - |noise| peaks where the noise passes through zero, which draws thin lines. Two sizes of them make the net.
    // The next noise limits it to patches, and the last one breaks it up into specks.
    opacity =
      max(
        opacity,
        smooth_ramp(
          0.55,
          1.0,
          (1.0 - abs(noise(warped * 1.7) * 2.2)) * 0.65 + (1.0 - abs(noise(warped * 4.3 + 3.0) * 2.2)) * 0.45,
        )
          * smooth_ramp(-0.05, 0.35, fbm(p * 0.6 + 20.0, 3))
          * smooth_ramp(-0.3, 0.3, noise(position * 180.0))
          * smooth_ramp(0.0, 0.6, 1.0 - params.calm) // none drifts in without waves, as in emit.wgsl
          * 0.9,
      );
  }

  // Normal of the foam: the slope of its height across the picture, plus a fine bumpiness.
  if (opacity > 0.0) {
    // Distance in space between the pixels to the left and right, in metres. Height difference over it is the slope.
    let spacing = view.pixelSize * surfaceDistance * 2.0;
    let heightSlope =
      vec2f(
        foam_height(pixel + vec2i(1, 0)) - foam_height(pixel - vec2i(1, 0)),
        foam_height(pixel - vec2i(0, 1)) - foam_height(pixel + vec2i(0, 1)),
      ) / spacing;

    // The bumps come from noise fixed in space, compared half a millimetre to the right and up. In a loop, because the
    // compiler copies `noise` to every place that calls it, which takes time when the page loads.
    let bumpOffsets = array(vec3f(0), view.right * 5e-4, view.up * 5e-4);
    var bumps: array<f32, 3>;
    for (var i = 0; i < 3; i++) {
      let p = position + bumpOffsets[i];
      bumps[i] = noise(p * 330.0) + 0.6 * noise(p * 800.0);
    }
    let bumpSlope = (vec2f(bumps[1], bumps[2]) - bumps[0]) * 0.6;

    // Tilt the normal of the water, or straight up for foam on rock. The limit avoids normals that lie flat.
    let tilt = clamp(heightSlope + bumpSlope, vec2f(-1.6), vec2f(1.6));
    let base = select(vec3f(0, 0, 1), normal, isWater);
    foamNormal = normalize(base - view.right * tilt.x - view.up * tilt.y);
    if (COVE) {
      foamNormal = normalize(mix(base, foamNormal, 0.60));
    }
  }

  // Remember the fine foam by itself before visible bubbles are added.
  var sheetOpacity = opacity;
  var sheetNormal = foamNormal;

  // ---- Bubbles ----

  // Close up, foam is one continuous film with round edges, and bubbles are only its texture. The film is where enough
  // soft specks add up, which joins neighbours like drops of water.
  // A dome can straddle a crest. Its overhang has no water normal to shade against.
  var bubble = select(textureLoad(domeTexture, pixel, 0), vec4f(0), COVE && !isWater);
  var collar = 0.0;
  // domes.wgsl stores the collar weight in the length of fine-cell normals.
  if (COVE && bubble.w < 0.0) {
    let strength = clamp(length(bubble.xyz), 1.0, 2.0);
    collar = (strength - 1.0) * smooth_ramp(0.5, 1.7, -bubble.w);
    bubble = vec4f(bubble.xyz / strength, bubble.w);
  }
  var resolved = smooth_ramp(0.75, 1.7, fine_radius() / (surfaceDistance * view.pixelSize));
  var isCell = select(0.0, 1.0, bubble.w < 0.0);

  // Light comes mostly from the sky behind the foam, so each bubble is a little brighter on its far side and darker on
  // the near one. Drawing the bright walls themselves would give every bubble an outline, like scales.
  var bump = isCell * dot(bubble.xyz - normal, normalize(view.up + view.sunDirection * 0.7));
  var rim = isCell * clamp(1.0 - dot(bubble.xyz, normal), 0.0, 1.0);
  var clear = smooth_ramp(0.24e-3, 0.42e-3, -bubble.w * surfaceDistance * view.pixelSize);

  // The bubbles themselves only roughen the edge of the film. Were each patch of them drawn to its own edge, foam would
  // fall apart into lobes. But soft specks reach a little further than bubbles do. Out there the film ends too, or a
  // glassy skin without bubbles would surround all foam.
  var film = isCell * smooth_ramp(0.55, 0.80, foamDensity + 0.16 - 0.45 * rim);

  // From further away a bubble is smaller than a pixel. Foam must not turn into a solid white sheet there, so give it
  // the film that the bubbles average out to. Then the water shows through thin foam at any distance and resolution.
  // Each soft speck is a little brighter on top, and the edge of the film is ragged, as it is close up.
  if (!COVE && isNear && inside_box(position.xy)) {
    let ragged = smooth_ramp(0.30, 0.85, foamDensity * (0.72 + 0.40 * foam.a) * edgeNoise);
    // Close pinholes in thick foam, but do not let the blurred amount reach beyond its edge.
    let thick = 0.9 * smooth_ramp(0.9, 1.7, foamWide) * smooth_ramp(0.10, 0.35, foamDensity);
    film = mix(max(ragged, thick), film, resolved);
    // Foam thins out towards the edge of a patch, and thin foam lets the water through. Without this a patch would end
    // like a cut-out. The threads on calm water are thin all over and stay as they are.
    film *= mix(mix(0.32, 1.0, smooth_ramp(0.12, 1.15, foamWide)), 1.0, params.calm);
    isCell = mix(1.0, isCell, resolved);
    rim = mix(0.34, rim, resolved);
    bump = mix(0.42 * foam.a - 0.06, bump, resolved);
    clear *= resolved;
    resolved = mix(FAR_FILM, 1.0, resolved);
  }
  let coveSheet = COVE && inside_box(position.xy);
  if (!coveSheet) {
    sheetOpacity = mix(sheetOpacity, film, resolved);
  } else if (isWater && bubble.w <= 0.0 && foamDensity > 0.0) {
    // At the fringe, reveal individual bubbles and the water between them.
    // Keep a continuous film where several layers overlap or cells are subpixel.
    // The particle footprint grows on Lite, but individual bubbles do not.
    let spacing = bead_spacing(params.bubbleSize) / (surfaceDistance * view.pixelSize);
    let visible = smooth_ramp(1.85, 3.5, spacing);
    // A ridge can be dense even at the edge. Look a few millimetres
    // across the sheet to distinguish its exposed side from its interior.
    let uv = fragCoord.xy / view.resolution;
    // Span at least four texels of the quarter-resolution coverage map.
    let dx = vec2f(max(0.004 / (surfaceDistance * view.pixelSize), 17.0), 0.0);
    var support = foamWide;
    if (visible > 0.0) {
      let steps = array(dx, -dx, dx.yx, -dx.yx);
      for (var i = 0; i < 4; i++) {
        support =
          min(support, textureSampleLevel(foamWideTexture, linearSampler, uv + steps[i] / view.resolution, 0.0).r);
      }
    }
    // A narrow strand can still have a dense core even with open water on both sides.
    let sparse = 1.0 - smooth_ramp(0.17, 1.27, max(support, 0.16 * foamWide));
    let size = -bubble.w / max(spacing, 1e-6);
    let cover = smooth_ramp(0.74, 1.36, foamDensity);
    let slope = 1.0 - dot(bubble.xyz, -rayDirection);
    let bead = isCell * (1.0 - smooth_ramp(0.09, 0.40, slope + max(0.0, size - 0.85) * 0.38));
    // Between exposed bubbles leave water visible even along bright ridges.
    let gaps = (1.0 - isCell) * visible * sparse;
    sheetOpacity = mix(sheetOpacity * (1.0 - gaps), 0.48 * cover * bead, sparse * visible);
  }
  sheetOpacity = max(sheetOpacity, collar);
  opacity = sheetOpacity;

  // The film lies nearly flat on the water. Its bubbles are clear, so light does not shade them like little white balls.
  let flat = normalize(mix(select(vec3f(0, 0, 1), normal, isWater), sheetNormal, 0.3));
  sheetNormal = normalize(mix(sheetNormal, mix(flat, bubble.xyz, 0.25 * isCell), resolved));
  foamNormal = sheetNormal;

  // Negative radii encode the projected size of individual fine bubbles.
  let small = smooth_ramp(0.50, 1.34, -bubble.w);
  if (COVE) {
    foamNormal = normalize(mix(sheetNormal, bubble.xyz, 0.94 * small * isCell));
  }

  // Larger bubbles fade in between a radius of 0.8 and 4 pixels.
  var dome = smooth_ramp(0.8, 4.0, bubble.w);
  if (COVE) {
    dome *= smooth_ramp(0.08, 0.50, foamWide);
  }
  if (bubble.w > 0.0) {
    // A bubble is a thin shell. Towards its rim the ray passes through more of it, so it looks denser there.
    let rim = 1.0 - max(dot(bubble.xyz, -rayDirection), 0.0);
    opacity = max(opacity * 0.92, 0.10 + 0.75 * rim * rim + 0.35 * smooth_ramp(0.05, 0.5, foamWide));
    opacity = min(opacity, 1.0);
    foamNormal = normalize(mix(foamNormal, bubble.xyz, 0.35 + 0.65 * dome));
  }

  // ---- Hand over to the view ----

  let surf =
    Surf(
      position,
      surfaceDistance,
      rayDirection,
      opacity,
      normal,
      foamWide,
      foamNormal,
      misc.g,
      pixel,
      isWater,
      isNear,
      misc.r,
      misc.b,
      fragCoord.xy,
      dome,
      sheetOpacity,
      sheetNormal,
      collar,
      max(foamDensity, 2.9 * collar),
      max(bubble.w, 0.0) * surfaceDistance * view.pixelSize,
      select(resolved, small, coveSheet && isWater),
      isCell,
      bump,
      rim,
      clear,
      film,
      foam.a,
    );
  var color: vec3f;
  switch (i32(view_mode_at(fragCoord.xy))) {
    case 1: {
      color = view_clay(surf);
    }
    case 2: {
      color = view_particles(surf);
    }
    case 3: {
      color = view_wetness(surf);
    }
    case 4: {
      color = view_mesh(surf);
    }
    default: {
      color = view_beauty(surf);
    }
  }

  // Preserve the walls of resolved cells, particularly where they meet a cap.
  let walls = smooth_ramp(1.6, 3.1, -bubble.w) * (0.41 + 0.15 * collar);
  let detail = select(min(surf.foamOpacity, 1.0), surf.sheetOpacity * (1.0 - 0.36 * surf.dome - walls), COVE);
  return vec4f(min(color, vec3f(14)), detail);
}
