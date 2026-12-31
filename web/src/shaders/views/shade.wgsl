/*
 * Final shading of a frame, once per pixel: collects what is known about the visible surface and hands it to a view.
 *
 * Every view lives in its own file and only sees a `Surf`, so changing one view cannot break another. With the
 * comparison split, pixels left of the line show Beauty and pixels right of it the chosen view.
 *
 * Input: the textures of the earlier passes (see surf.wgsl). Output: linear colour for post.wgsl, with the amount of
 * foam in alpha. Single droplets are drawn on top afterwards. Numbers without an explanation were tuned by eye.
 */

/// The threads of seathreads.wgsl as they are drawn: thin at the edges, and lacy with small holes where they are wide.
fn open_threads(position: vec2f) -> f32 {
  let net = sea_threads(position);
  if (net <= 0.02) {
    return 0.0;
  }
  let bent = position + 0.004 * vec2f(noise(vec3f(position, 5.0) * 90.0), noise(vec3f(position, 9.0) * 90.0));
  let holes = smooth_ramp(0.10, 0.42, border_gap(bent * 75.0, 37).x);
  let grain = 0.40 * noise(vec3f(position, 1.0) * 130.0) + 0.55 * noise(vec3f(position, 3.0) * 330.0);
  let foam = smooth_ramp(0.30, 1.25, net + grain - 0.38 * holes);
  return 0.95 * foam * smooth_ramp(0.0, 0.6, 1.0 - params.calm);
}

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
    // Seen from far off, both would be finer than a pixel and look like grain.
    let sharp = select(1.0, smooth_ramp(0.0022, 0.0010, view.pixelSize * surfaceDistance), DIORAMA);
    edgeNoise = 1.0 + (0.22 * noise(position * 210.0) + 0.12 * noise(position * 520.0)) * sharp;
    let sheet = smooth_ramp(0.45, 1.30, foamWide);
    let specks = smooth_ramp(0.28, 0.72, foamDensity * edgeNoise);

    // Foam left behind on rock is thinner than foam on water.
    opacity = mix(specks, 1.0, sheet) * select(0.6, 1.0, isWater);
  }

  if (DIORAMA) {
    // Threads: only what lies right at the pixel counts, or a thread would get a wide pale border.
    let grit = 1.0 + 0.45 * noise(position * 260.0);
    opacity = select(0.0, (1.0 - exp(-1.15 * max(foamDensity - 0.22, 0.0) * grit)) * select(0.6, 1.0, isWater), isNear);
  }

  // Outside the simulated box there are no foam particles. Paint a drifting net of foam streaks instead. It matches
  // the foam that the simulation lets in from the open sea (`lace` in emit.wgsl), so the border does not show.
  if (DIORAMA && isWater) {
    // Both kinds of foam overlap for a few decimetres, where one fades out while the other fades in. Particles are born from
    // the same net (emit.wgsl) and then drift away from it, so a sharp change would cut every thread in two.
    let painted = smooth_ramp(WATER_FRONT + 0.42, WATER_FRONT + 0.10, position.y);
    opacity *= smooth_ramp(WATER_FRONT + 0.02, WATER_FRONT + 0.24, position.y);
    if (painted > 0.0 && all(cut_face(position) == vec3f(0))) {
      opacity = max(opacity, painted * open_threads(position.xy) * smooth_ramp(0.2, 0.6, normal.z));
    }
  } else if (isWater && !inside_box(position.xy)) {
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
    let sharp = select(1.0, smooth_ramp(0.0022, 0.0010, view.pixelSize * surfaceDistance), DIORAMA);
    let bumpSlope = (vec2f(bumps[1], bumps[2]) - bumps[0]) * 0.6 * sharp;

    // Tilt the normal of the water, or straight up for foam on rock. The limit avoids normals that lie flat.
    let tilt = clamp(heightSlope + bumpSlope, vec2f(-1.6), vec2f(1.6));
    let base = select(vec3f(0, 0, 1), normal, isWater);
    foamNormal = normalize(base - view.right * tilt.x - view.up * tilt.y);
    if (COVE) {
      foamNormal = normalize(mix(base, foamNormal, 0.60));
    }
  }

  let bubble = textureLoad(domeTexture, pixel, 0);
  let pixels = bubble.w / max(surfaceDistance * dot(rayDirection, view.forward) * view.pixelSize, 1e-6);
  let dome = select(0.0, smoothstep(0.5, 2.0, pixels) * smoothstep(0.26, 0.96, foamWide), isWater);
  let capNormal = mix(foamNormal, bubble.xyz, dome);
  let surf =
    Surf(
      position,
      surfaceDistance,
      rayDirection,
      max(opacity, dome),
      normal,
      foamWide,
      capNormal,
      misc.g,
      pixel,
      isWater,
      isNear,
      misc.r,
      misc.b,
      fragCoord.xy,
      dome,
      opacity,
      foamNormal,
      foamDensity,
      bubble,
      foam.gb,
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

  // Avoid smoothing away resolved cap highlights and fine pore walls.
  let detail = surf.sheetOpacity * (1.0 - 0.70 * max(dome, min(foam.g, 1.0)));
  return vec4f(min(color, vec3f(14)), detail);
}
