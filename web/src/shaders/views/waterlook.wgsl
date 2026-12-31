/*
 * How water looks in the Beauty view: what it reflects, what shows through it, and the light scattered inside it.
 *
 * The surface splits light in two. The Fresnel equations say how much is reflected; the rest is refracted into the
 * water. There it travels on until it meets rock or leaves through the back of a wave. On the way, the water absorbs
 * light, red most of all, and scatters some of it towards the eye. Bubbles scatter far more, which makes water look
 * milky.
 *
 * Absorption and scattering are per metre of water and come from settings.ts (view.absorb, view.scatter). Numbers
 * without an explanation were tuned by eye.
 */

@group(1) @binding(5) var causticTexture: texture_2d<f32>;

fn focused_light(p: vec3f, depth: f32) -> vec3f {
  let uv = bed_uv(p, sun_in_water());
  let edge = min(uv, 1.0 - uv);
  let weight = smoothstep(0.0, 0.09, min(edge.x, edge.y));
  // Approximate the wavelength-dependent lateral shift of the refracted sun.
  let delta = 0.006 * clamp(depth, 0.0, 0.22) * view.sunDirection.xy / DOMAIN.xy;
  let flux =
    vec3f(
      textureSampleLevel(causticTexture, linearSampler, uv + delta, 0.0).r,
      textureSampleLevel(causticTexture, linearSampler, uv, 0.0).r,
      textureSampleLevel(causticTexture, linearSampler, uv - delta, 0.0).r,
    );
  // Compress peaks smoothly so that overlapping folds retain mineral detail.
  let excess = max(vec3f(0), flux - 1.0);
  let gain = clamp(flux, vec3f(0.44), vec3f(1)) + 2.45 * excess * excess / (excess * excess + 5.5);
  return mix(vec3f(1), gain, weight);
}

/// How much thick clouds of sand weaken light, per metre, and the colour they glow in.
const SILT_DENSITY = 95.0;
const SILT_COLOR = vec3f(0.470, 0.285, 0.165);

/// How strongly bubbles scatter light at a point, per metre. It levels off, so that dense clouds do not turn into
/// solid white.
fn bubble_density(p: vec3f) -> f32 {
  let density = volume_at(p).r * 1.1 * view.bubbleBrightness;
  return density / (1.0 + 0.012 * density);
}

/// Normal of the water with ripples. They are finer than the simulation can resolve, so they only tilt the normal, and
/// they fade out on steep water.
fn rippled_normal(position: vec3f, normal: vec3f) -> vec3f {
  let scale = select(vec2f(1), vec2f(0.46, 0.92), COVE);
  let slope = ripples(position.xy * scale, view.time) * view.rippleStrength;
  return normalize(normal - vec3f(slope, 0) * max(normal.z, 0.0));
}

/// Glitter of the sun on water seen from afar: how bright, 0 for none.
///
/// Ripples smaller than a pixel tilt in all directions. Now and then one of them mirrors the sun into the eye for a moment.
/// The surface is divided into cells a few pixels wide with one such ripple each. How likely it is to flash depends
/// on how far it would have to tilt away from the wave that carries it (the slope distribution of Cox and Munk).
fn sun_glitter(p: vec3f, normal: vec3f, toEye: vec3f, surfaceDistance: f32) -> f32 {
  let halfway = normalize(toEye + view.sunDirection);
  if (halfway.z < 0.1 || view.sunDirection.z < 0.02) {
    return 0.0;
  }
  let tilt = halfway.xy / halfway.z - normal.xy / max(normal.z, 0.25);
  let roughness = 0.265 * (1.0 - 0.7 * params.calm);
  let chance = exp(-dot(tilt, tilt) / (2.0 * roughness * roughness));
  if (chance < 0.004) {
    return 0.0;
  }

  // Cells have sizes that double from one level to the next. Two levels are blended, so nothing jumps while zooming.
  // They cover the same part of the screen however finely the picture is drawn.
  let pixel = view.pixelSize * surfaceDistance * max(view.resolution.y / 1080.0, 1.0);
  let level = log2(pixel * 2.3);
  var light = 0.0;
  for (var i = 0; i < 2; i++) {
    let size = exp2(floor(level) + f32(i));
    let place = p.xy / size;
    let cell = vec2i(floor(place));
    let random = hash3(cell.x, cell.y, i32(floor(level)) + i);
    let a = f32(random & 255u) / 255.0;
    let b = f32((random >> 8u) & 255u) / 255.0;
    let c = f32((random >> 16u) & 255u) / 255.0;
    let d = f32(random >> 24u) / 255.0;
    let gap = length(place - floor(place) - 0.3 - 0.4 * vec2f(a, b)) * size / pixel;
    // Each one flashes at its own pace.
    let flash = pow(0.5 + 0.5 * sin(view.time * (3.0 + 5.0 * c) + 6.2832 * d), 6.0);
    let share = select(1.0 - fract(level), fract(level), i == 1);
    light +=
      share
        * flash
        * (0.25 + 1.5 * a * b)
        * smooth_ramp(1.3, 0.3, gap)
        * smooth_ramp(0.0, 0.02, chance * 0.028 - c * d);
  }
  // Seen close up the ripples themselves can be seen to shine, and only a few flashes are left.
  let far = select(1.0, mix(0.10, 1.0, smooth_ramp(0.9, 2.8, surfaceDistance)), DIORAMA);
  return (light * 5.0 + 0.016 * chance) * far;
}

/// Colour of the water surface at a point.
///
/// `surfacePoint` is the visible point, `surfaceNormal` its normal without ripples, `rayDirection` the direction from
/// the eye, `surfaceDistance` the distance from the eye in metres, and `seed` a number from 0 to 1 that differs
/// between pixels.
fn shade_water(
  surfacePoint: vec3f,
  surfaceNormal: vec3f,
  rayDirection: vec3f,
  surfaceDistance: f32,
  seed: f32,
) -> vec3f {
  // ---- Normal with ripples ----

  if (DIORAMA) {
    rippleDistance = surfaceDistance;
  }
  var normal = rippled_normal(surfacePoint, surfaceNormal);

  // Water that runs out on sand is a flat film. The particles draw its edge as a round bead, whose steep side would mirror the
  // dark surroundings.
  let film = sand_film(surfacePoint);
  normal = normalize(mix(normal, vec3f(0, 0, 1), 0.85 * film));

  // The tilt must not turn a visible surface away from the eye.
  let facing = dot(normal, rayDirection);
  if (facing > -0.03) {
    normal = normalize(normal - rayDirection * (facing + 0.03));
  }
  let toEye = -rayDirection;
  let cosView = dot(normal, toEye);

  // ---- Reflection ----

  // Water reflects 2 % of the light seen straight on, and nearly all of it at a flat angle.
  let fresnel = min(schlick(cosView, 0.02) * view.reflectivity, 1.0);

  // Two things can be seen on water: a reflection (0), and what lies behind it (1). Each is rock at a point or sky in a
  // direction. Their colours are looked up together further below, because the compiler copies those long functions to
  // every place that calls them. Six copies made this shader take twice as long to compile.
  var isRock = array(false, false);
  var isSky = array(false, false);
  // A point on rock, or a direction towards the sky.
  var seen = array(vec3f(0), vec3f(0));
  // What the colour behind is multiplied with, and what is added to it.
  var behindFactor = vec3f(1);
  var behindExtra = vec3f(0);

  // Follow the reflected ray, from 6 mm above the surface, for up to 1.2 m. It meets either rock or the sky.
  let reflectedRay = reflect(rayDirection, normal);
  let reflectionStart = surfacePoint + normal * 0.006;
  let reflectionHit = rock_hit_coarse(reflectionStart, reflectedRay, 0.004, 1.2);
  isRock[0] = reflectionHit < 1.2;
  isSky[0] = !isRock[0];
  seen[0] = select(reflectedRay, reflectionStart + reflectedRay * reflectionHit, isRock[0]);

  // ---- The way through the water ----

  // Refraction with the ratio of refractive indices, air to water: 1 / 1.33, about 0.75.
  let refractedRay = refract(rayDirection, normal, 0.75);
  let refractionStart = surfacePoint - normal * 0.004;

  // Where the ray meets rock, up to 1.5 m away. If it meets none, it ends at the latest on the floor at z = 0.
  var rockHit = rock_hit_coarse(refractionStart, refractedRay, 0.0, 1.5);
  if (rockHit >= 1.5 && refractedRay.z < 0.0) {
    rockHit = min(refractionStart.z / -refractedRay.z, 1.5);
  }

  // Where it leaves the water again, through the back of a crest or a sheet.
  var exitDistance = 1e3;
  if (DIORAMA || inside_box(surfacePoint.xy)) {
    exitDistance = water_march(refractionStart, refractedRay, 0.010, rockHit, -1.0);

    // If water begins again within 35 mm, this was only a small gap, not the back of a wave. Ignore the exit.
    if
      (exitDistance < rockHit && water_march(
        refractionStart,
        refractedRay,
        exitDistance + 0.004,
        min(exitDistance + 0.035, rockHit),
        1.0,
      ) < min(exitDistance + 0.035, rockHit))
    {
      exitDistance = rockHit;
    }
  }
  // Particles are sparse right above the sand, which looks like a gap in the water. It is not one: the ray goes on to the bed.
  if (DIORAMA && exitDistance < rockHit && rockHit - exitDistance < 0.07) {
    exitDistance = rockHit;
  }
  // A film has no back: past its round edge lies nothing but the sand next to it.
  if (film > 0.3) {
    exitDistance = 1e3;
  }
  if (DIORAMA) {
    // Out through a side of the block.
    let sides =
      ray_box(
        refractionStart,
        safe_inverse(refractedRay),
        vec3f(BLOCK_LEFT, BLOCK_FRONT, 0),
        vec3f(WATER_RIGHT, water_box_max().yz),
      );
    exitDistance = min(exitDistance, select(max(sides.y, 0.0), 1e3, film > 0.3));
  }
  // Light comes from above, and enters through the surface even where the block is seen from its side.
  let surfaceTop = select(surfacePoint.z, max(surfacePoint.z, SEA_LEVEL), DIORAMA);
  let isThin = exitDistance < rockHit;
  let pathLength = min(exitDistance, rockHit);
  let pathEnd = refractionStart + refractedRay * pathLength;

  // ---- What lies behind the water ----

  if (isThin) {
    // Look out through the back of a crest or sheet. For simplicity the ray goes on in its original direction, as if
    // it were bent back on leaving. It can meet more water, rock or the sky.
    let backPoint = refractionStart + refractedRay * (exitDistance + 0.005);
    let farRock = rock_hit_coarse(backPoint, rayDirection, 0.0, 1.5);
    let farWater = water_march(backPoint, rayDirection, 0.005, farRock, 1.0);
    if (farWater < farRock) {
      // More water: a cheaper version of this whole function, with sky reflection, a colour by depth, and bubbles.
      let farPoint = backPoint + rayDirection * farWater;
      let farNormal = rippled_normal(farPoint, water_normal(farPoint));
      let farDepth = rock_hit_coarse(farPoint, normalize(rayDirection * 0.75 - farNormal * 0.35), 0.004, 0.5);
      let farBubbles = bubble_density(farPoint - farNormal * 0.01);
      // Seen from behind or edge-on, the surface would count as a perfect mirror and flash in bright cyan. The lower
      // limit for the angle prevents that.
      isSky[1] = true;
      seen[1] = reflect(rayDirection, farNormal);
      behindFactor = vec3f(schlick(max(-dot(farNormal, rayDirection), 0.25), 0.02));
      // Right behind a small ripple this is still the same water, so it must not be brighter than what is around it. The
      // glow is for the gap behind a tall wave.
      let glow = mix(0.25, 1.0, smooth_ramp(0.04, 0.25, farWater));
      behindExtra =
        glow
          * max(
            mix(
              vec3f(0.030, 0.050, 0.045) + view.paleTint * 0.12,
              vec3f(0.008, 0.045, 0.058) + view.paleTint * 0.2,
              smooth_ramp(0.0, 0.25, farDepth),
            ),
            vec3f(0.002),
          )
          * (0.3 * view.skyLight + 0.7 * view.sunInWater) + (vec3f(0.16, 0.26, 0.28) + view.paleTint * 0.3)
          * (farBubbles / (farBubbles + 40.0))
          * (0.25 * view.skyLight + 0.9 * max(dot(farNormal, view.sunDirection), 0.0) * view.sunInWater);
    } else if (farRock < 1.5) {
      isRock[1] = true;
      seen[1] = backPoint + rayDirection * farRock;
    } else {
      isSky[1] = true;
      seen[1] = rayDirection;
      behindFactor = vec3f(0.4);
    }
  } else if (rockHit < 1.49) {
    // Rock under water. Inlet retains its inexpensive ripple approximation.
    isRock[1] = true;
    seen[1] = pathEnd;
    behindFactor = 0.85 * exp(-view.absorb * max(surfaceTop - pathEnd.z, 0.0) * 0.8);
    if (!COVE) {
      let r = ripples(pathEnd.xy * 0.8 + vec2f(3, 1), view.time);
      behindFactor *= 1.0 + 3.5 * max(0.10 - abs(r.x + r.y), -0.1) * min(view.rippleStrength, 1.0);
    }
  }

  // A film lies so close to the sand that the point is lifted, or the sand would shade it. Shadow of the rock on the surface. Water in shadow still gets 30 %, because light spreads sideways inside it.
  let sunlit = mix(0.30, 1.0, rock_shadow(surfacePoint + surfaceNormal * 0.006 + vec3f(0, 0, 0.022 * film)));

  var focus = vec3f(1);
  if (view.caustics > 0.0 && isRock[1] && !isThin) {
    focus =
      mix(vec3f(1), focused_light(pathEnd, surfacePoint.z - pathEnd.z), smoothstep(0.012, 0.08, pathLength) * sunlit);
  }
  var colors = array(vec3f(0), vec3f(0));
  for (var i = 0; i < 2; i++) {
    if (COVE && i == 1 && isRock[i] && seen[i].z < 0.30) {
      let p = seen[i];
      let stone = pebble_bed(p.xy);
      if (p.z < stone.height + 0.009) {
        let n = rock_normal(p, 0.004);
        colors[i] = pebble_color(p, -refractedRay, n, stone, 0.64 * sunlit * focus, 1.0, -sun_in_water());
        continue;
      }
    }
    if (isRock[i]) {
      colors[i] = rock_color_coarse(seen[i]) * select(vec3f(1), mix(vec3f(1), focus, 0.65), i == 1);
    } else if (isSky[i]) {
      colors[i] = surroundings(seen[i]);
    }
  }
  if (COVE) {
    // The coarse reflection misses the pale upper face and the opening above the low left bank.
    if (isRock[0]) {
      let bounce =
        smooth_ramp(0.36, 0.55, seen[0].z) * smooth_ramp(0.98, 1.1, seen[0].x) * smooth_ramp(1.4, 1.28, seen[0].x);
      colors[0] *= 1.9 + 5.0 * bounce;
      // Diffuse skylight reflected by the shaded cliffs.
      colors[0] += view.skyLight * vec3f(0.24, 0.38, 0.48) * smooth_ramp(-0.04, 0.42, reflectedRay.z);
      colors[0] += view.sunColor * (bounce * 0.027);
      let opening = smooth_ramp(1.10, 0.58, seen[0].x) * smooth_ramp(0.32, 0.61, reflectedRay.z);
      colors[0] += vec3f(0.68, 1.12, 1.48) * view.skyLight * opening;
    }
    // Grazing rays see a bright strip of sky between the rocks.
    let gap =
      smooth_ramp(1.21, 0.78, surfacePoint.x)
        * smooth_ramp(0.01, 0.2, reflectedRay.z)
        * smooth_ramp(0.43, 0.27, reflectedRay.z);
    colors[0] += view.skyLight * vec3f(0.68, 0.81, 0.94) * gap;
  }
  // The rounded crest of a wave mirrors the pale beach at a flat angle. Ripples too small to draw break that image up and mix it
  // with the sky.
  if (DIORAMA && isRock[0]) {
    colors[0] *= vec3f(0.26, 0.36, 0.48);
  }
  let reflection = colors[0];
  // Light scattered back through the thin layer of water above the bed.
  // Keep a fold readable as it crosses from pale quartz onto darker stones.
  let glimmer = max(focus - 1.0, vec3f(0)) * view.sunInWater * vec3f(0.041, 0.057, 0.062);
  // `rock_color_coarse` is dim, which suits dark rock in deep water. Under a film, sand is as bright as the wet sand beside it.
  if (film > 0.0 && isRock[1]) {
    behindFactor = mix(behindFactor, vec3f(mix(1.0, 1.9, sunlit)), film * sand_share(seen[1]));
  }
  var behind = (colors[1] + glimmer) * behindFactor + behindExtra;
  if (DIORAMA) {
    // Past the back edge of the block there may be no water to take a normal from. The result is then not a number, which would
    // light up as a white patch. `max` turns it into 0.
    behind = max(behind, vec3f(0));
  }

  // ---- Light scattered inside the water ----

  // Six steps along the refracted ray, over 45 cm at most. They are close together near the surface, where most of
  // the light comes from. `transmittance` is the share of light that still gets through from there to the surface.
  var scattered = vec3f(0);
  var transmittance = vec3f(1);
  let marchLength = min(pathLength, 0.45);
  for (var i = 0; i < 6; i++) {
    // Squaring the fraction bunches the steps up at the start. `seed` shifts them, which turns bands into fine noise.
    let fraction = (f32(i) + seed) / 6.0;
    let p = refractionStart + refractedRay * (marchLength * fraction * fraction);
    // Exact lengths for the block: across its large calm surface, the noise of the shorter formula shows as grain.
    let stepLength = marchLength * select((2.0 * fraction + 0.05) / 6.0, (2.0 * f32(i) + 1.0) / 36.0, DIORAMA);
    // Beyond the solver box nothing floats in the water.
    let inside = select(1.0, smooth_ramp(WATER_FRONT, WATER_FRONT + 0.12, p.y), DIORAMA);
    let bubbles = bubble_density(p) * inside;
    // Clouds of sand, with wisps finer than the grid that carries them.
    let silt = SILT_DENSITY * volume_at(p).b * inside * (0.75 + 0.8 * noise(p * 42.0 - vec3f(0, 0, view.time * 0.5)));

    // Light that arrives here from above, dimmed by the water over this point (Beer-Lambert law).
    let arriving =
      exp(-view.absorb * max(surfaceTop - p.z, 0.0) * 0.9) * (0.42 * view.skyLight + 0.95 * sunlit * view.sunInWater);

    // The sides of a block let light in as well, most of all the one that faces the sun.
    let sideLight = select(1.0, 2.1 + 3.2 * sunlit * max(dot(cut_face(surfacePoint), view.sunDirection), 0.0), DIORAMA);

    // Extinction is all that weakens light along the ray: absorption, and scattering by bubbles. Dividing by it and
    // multiplying by (1 - stepTransmittance) adds up the scattered light over the whole step exactly.
    let extinction = view.absorb + bubbles + silt;
    let stepTransmittance = exp(-extinction * stepLength);
    scattered +=
      transmittance
        * (view.scatter * 0.55 + (vec3f(0.62, 0.90, 0.95) + view.paleTint) * (bubbles * 0.24) + SILT_COLOR * silt)
        * arriving
        * sideLight
        / extinction
        * (1.0 - stepTransmittance);
    transmittance *= stepTransmittance;
  }

  // Absorption over the rest of the way, beyond the part that was marched.
  transmittance *= exp(-view.absorb * max(pathLength - marchLength, 0.0));

  // ---- Put it together ----

  var glitter = 0.0;
  if (DIORAMA && all(cut_face(surfacePoint) == vec3f(0))) {
    glitter = sun_glitter(surfacePoint, normal, toEye, surfaceDistance) * sunlit * (1.0 - film);
  }

  // Reflection, then everything from inside and behind the water, then the glitter of the sun. The highlight gets
  // broader with distance, when ripples become smaller than a pixel, and is capped so that single pixels do not
  // flash.
  return
    reflection * fresnel
      + view.sunColor * glitter
      + (scattered + behind * transmittance) * (1.0 - fresnel)
      + min(
        view.sunColor * (sunlit
          * 0.62
          * ggx(normal, toEye, view.sunDirection, 0.020 + 9.0 * view.pixelSize * surfaceDistance)
          * schlick(dot(normalize(toEye + view.sunDirection), toEye), 0.02)
          * select(0.23, 0.07, DIORAMA)),
        vec3f(select(8.0, 1.5, DIORAMA)),
      );
}
