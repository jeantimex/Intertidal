/*
 * The look of glacier ice. Takes the place of stone.wgsl in Glacier and has the same functions.
 *
 * Ice is white and blue for one and the same reason. Light enters it, is scattered back and forth by the air bubbles
 * trapped inside and leaves again. On its way, the ice absorbs red light, a little green and next to no blue. In a crust
 * full of air the way is short, and all colours come back: white. In old, clear ice light travels far before it meets a
 * bubble, and only blue is left. The theory of Kubelka and Munk turns the ratio of absorption to scattering into a colour,
 * so there is a single number to choose for each point: how clear the ice is.
 *
 * This file has no entry point. It needs icecave.wgsl, rockfield.wgsl, view.wgsl and common.wgsl. Lengths are in metres.
 * Numbers without an explanation were tuned by eye.
 */

/// How strongly ice absorbs red, green and blue, relative to red.
const ICE_ABSORPTION = vec3f(1.0, 0.24, 0.085);

/// The same per metre of the model, for light that shines through thin parts.
const ICE_THROUGH = 17.0;

/// Share of the light that the picture shows, to keep snow in the sun just below white.
const ICE_EXPOSURE = 0.098;

/// What a point on the ice looks like when dry and when wet.
struct Look {
  dry: vec3f,
  wet: vec3f,
}

/// Colour of a thick layer of ice (Kubelka-Munk). `clearness` is the absorption of red light over the scattering: about
/// 0.01 for snow, 0.3 for pale blue and 10 for the deepest blue.
fn ice_color(clearness: f32) -> vec3f {
  let ratio = ICE_ABSORPTION * clearness;
  return 1.0 + ratio - sqrt(ratio * ratio + 2.0 * ratio);
}

/// How clear the ice is at a point, see `ice_color`. `crust` comes from `ice_crust`, `up` is 1 on level ground.
fn ice_clearness(p: vec3f, crust: f32, up: f32) -> f32 {
  // Old snow layers with more or fewer bubbles, bent by the flow of the ice.
  let bend = ice_layer(p);
  let bands = noise(vec3f(p.xy * 1.5, bend * 30.0)) + 0.6 * noise(vec3f(p.xy * 3.0, bend * 95.0));
  let patches = fbm(p * vec3f(8.0, 8.0, 5.0) + 11.0, 3);

  // Veins of clear ice, where water has frozen in old cracks, and grains as fine as the picture can show.
  let vein =
    max(
      smooth_ramp(0.045, 0.008, abs(noise(p * vec3f(4.2, 4.2, 1.9) + 60.0))) * smooth_ramp(
        -0.05,
        0.25,
        noise(p * 3.1 + 70.0),
      ),
      0.8 * ice_crack(p),
    );
  let grains = noise(p.yzx * 150.0 + p * 60.0) + 0.7 * noise(p * 340.0 + p.zxy * 110.0);

  // Deep inside the cave the ice was never near the air.
  let deep = smooth_ramp(0.95, 1.55, p.y) * smooth_ramp(0.05, 0.0, cave_distance(p));

  // The number spans three orders of magnitude, so it is mixed as a logarithm. Snow lies on everything level.
  var level =
    mix(1.1 + 1.7 * deep, -3.3, crust)
      + 0.9 * bands * (1.0 - 0.7 * crust)
      + 1.6 * patches
      + (0.4 + 1.9 * crust) * vein
      + (0.25 + 0.75 * crust) * grains;
  level = mix(level, -4.6, 0.85 * smooth_ramp(0.45, 0.85, up));
  return exp(level);
}

/// Fine dirt: wind-blown dust in some layers, and dark specks that have melted into the crust. 0 clean, 1 dirty.
fn ice_dirt(p: vec3f, crust: f32) -> f32 {
  let bend = ice_layer(p) + 0.006 * noise(p * 23.0);
  let layers =
    smooth_ramp(0.30, 0.62, noise(vec3f(p.xy * 0.9, bend * 21.0))) * smooth_ramp(-0.15, 0.35, noise(p * 6.0 + 9.0));
  let specks = smooth_ramp(0.42, 0.72, noise(p * 75.0)) * smooth_ramp(0.0, 0.4, noise(p * 7.0 + 50.0)) * crust;
  return clamp(0.42 * layers + 0.55 * specks, 0.0, 1.0);
}

/// Share of the light that gets through the ice to a point from one direction, for red, green and blue.
///
/// Adds up the ice along the way. Thin edges glow turquoise, thick parts let nothing through.
fn light_through(p: vec3f, direction: vec3f) -> vec3f {
  var thickness = 0.0;
  var t = 0.006;
  for (var i = 0; i < 12; i++) {
    let stepLength = 0.008 + 0.22 * t;
    // How much of the step lies in the ice. Counting whole steps would draw contour lines.
    let inside = -rock_distance(p + direction * (t + 0.5 * stepLength));
    thickness += stepLength * clamp(0.5 + inside / stepLength, 0.0, 1.0);
    t += stepLength;
  }

  // Bubbles scatter light sideways out of the beam as well, whatever its colour.
  return exp(-(ICE_ABSORPTION * ICE_THROUGH + 3.0) * thickness);
}

/// Light of the sky in a hollow of ice. Light that finds its way in is reflected from wall to wall, and each time takes on
/// more of the colour of the ice. White hollows are therefore bright, and blue ones an even deeper blue.
fn hollow_light(open: f32, albedo: vec3f) -> vec3f {
  let occlusion = mix(0.09, 1.0, open);
  return occlusion / (1.0 - albedo * (1.0 - occlusion) * 0.92);
}

/// How much of a point is sea bed rather than ice, from 0 to 1.
fn silt_share(p: vec3f, up: f32) -> f32 {
  return smooth_ramp(0.27, 0.235, p.z + 0.012 * noise(p * 14.0)) * smooth_ramp(0.35, 0.75, up);
}

/// Colour of the sea bed: grey-brown silt, ground from the rock by the glacier, with some gravel.
fn silt_color(p: vec3f) -> vec3f {
  return vec3f(0.155, 0.150, 0.135) * (1.0 + 0.35 * fbm(p * 13.0, 3) + 0.35 * noise(p * 120.0));
}

/// A cheap estimate of the light coming from a point on the ice, for ice seen in or through water.
fn rock_color_coarse(p: vec3f) -> vec3f {
  let normal = rock_normal(p, 0.009);
  let albedo = mix(ice_color(ice_clearness(p, ice_crust(p), normal.z)), silt_color(p), silt_share(p, normal.z));

  // One sample stands in for ambient occlusion. In the cave it gets darker with depth.
  let open =
    clamp(0.35 + rock_distance(p + normal * 0.10) * 6.5, 0.12, 1.0) * mix(
      1.0,
      0.45,
      smooth_ramp(0.0, -0.12, cave_distance(p)),
    );
  // Under water the sun arrives from all sides, so the bed shows no sharp shadows.
  let shadow = mix(rock_shadow(p + normal * 0.012), 0.35, silt_share(p, normal.z));
  let sun = max(dot(normal, view.sunDirection), 0.0) * shadow;
  return albedo * ICE_EXPOSURE * (ambient_light(normal) * hollow_light(open, albedo) + view.sunColor * sun);
}

/// Full shading of a visible point, dry and wet.
///
/// `normal` includes the relief, `grainNormal` the finest grain as well. `roughness` is 0 for clear ice and 1 for crust.
/// `occlusion` is the share of the sky the point sees, `cavity` is low in hollows of the relief, `sunVisibility` is the share of the sun. `cavity` is low in hollows of the relief.
fn rock_look(
  p: vec3f,
  rayDirection: vec3f,
  normal: vec3f,
  grainNormal: vec3f,
  roughness: f32,
  occlusion: f32,
  cavity: f32,
  sunVisibility: f32,
) -> Look {
  let toEye = -rayDirection;
  // Meltwater gathers in the recesses of the relief and clears the ice there. This is what makes fine detail readable
  // even in full sun, where white ice has hardly any shading of its own.
  let recess = smooth_ramp(0.86, 0.47, cavity);
  let clearness = ice_clearness(p, roughness, normal.z) * (1.0 + 5.0 * recess);
  let dirt = ice_dirt(p, roughness);
  var color = ice_color(clearness) * (1.0 - 0.28 * recess) * mix(vec3f(1), vec3f(0.30, 0.27, 0.24), dirt);
  // Water fills the pores of the crust, which then scatters less.
  var wetColor = ice_color(clearness * 2.6 + 0.04) * mix(vec3f(1), vec3f(0.22, 0.20, 0.18), dirt);

  let silt = silt_share(p, normal.z);
  color = mix(color, silt_color(p), silt);
  wetColor = mix(wetColor, 0.6 * silt_color(p), silt);

  // ---- Light that enters the surface near this point ----

  // Light spreads inside the ice before it comes out again, which rounds off the shading and evens out fine relief.
  let soft = normalize(mix(normal, grainNormal, 0.60 + 0.35 * roughness));
  let facing = dot(soft, view.sunDirection);
  let wrap = mix(0.16, 0.02, roughness);
  let direct = view.sunColor * (max((facing + wrap) / (1.0 + wrap), 0.0) * sunVisibility);
  // Light from below is reflected by the sea, which is dark. The evening sky is brightest on the side of the sun, which
  // gives ice in the shade its shape.
  let sunSide = dot(soft, normalize(vec3f(view.sunDirection.xy, 0.35)));
  let sky = ambient_light(soft) * (1.3 + 0.85 * sunSide);

  // ---- Light that comes through the ice from behind ----

  let clear = 1.0 - 0.8 * roughness;
  var through = view.sunColor * light_through(p, view.sunDirection) * (0.30 * clear * smooth_ramp(0.35, -0.25, facing));
  through += view.skyLight * light_through(p, normalize(vec3f(0, 0.35, 1) - normal * 0.8)) * (0.35 * clear);

  // Even the narrowest cleft is lit from inside the ice, by light that has come a long way and is deep blue.
  through += view.skyLight * ice_color(6.0) * (0.55 * clear * (1.0 - occlusion));

  // ICE_EXPOSURE is what a camera would do: ice is ten times as bright as basalt.
  let dryLight = direct + sky * hollow_light(occlusion * occlusion, color);
  let wetLight = direct + sky * hollow_light(occlusion * occlusion, wetColor);
  var dry = (color * dryLight + through) * ICE_EXPOSURE;
  var wet = (wetColor * wetLight + through) * ICE_EXPOSURE;

  // ---- Light that is reflected by the surface ----

  // Clear ice is polished by melting, crust is dull. Ice reflects 1.8 % of the light seen straight on.
  let fresnel = schlick(dot(normalize(toEye + view.sunDirection), toEye), 0.018);
  let gloss = mix(0.16, 0.50, roughness);
  dry += view.sunColor * (sunVisibility * fresnel * ggx(grainNormal, toEye, view.sunDirection, gloss) * 0.55);

  let filmNormal = normalize(mix(normal, grainNormal, 0.35));
  let reflected = reflect(rayDirection, filmNormal);
  let mirror = sky_color(reflected) * (occlusion * smooth_ramp(-0.25, 0.35, dot(reflected, normal)));
  dry += mirror * (schlick(dot(filmNormal, toEye), 0.018) * mix(0.55, 0.12, roughness));
  wet += mirror * (schlick(dot(filmNormal, toEye), 0.022) * 0.75);
  wet += min(view.sunColor * (sunVisibility * fresnel * ggx(filmNormal, toEye, view.sunDirection, 0.09)), vec3f(5));

  // Crystals of a few millimetres: some happen to mirror the sun into the eye. The cap keeps single pixels from flashing.
  let crystalPosition = p * 330.0 + noise(p * 210.0);
  let cell = vec3i(floor(crystalPosition));
  let bits = hash3(cell.x, cell.y, cell.z);
  let tilt = vec3f(vec3u(bits & 1023u, (bits >> 10u) & 1023u, (bits >> 20u) & 1023u)) / 511.5 - 1.0;
  let crystal = ggx(normalize(normal + tilt * 0.5), toEye, view.sunDirection, 0.07);
  dry += min(view.sunColor * (sunVisibility * fresnel * crystal * 0.35), vec3f(1.6));
  return Look(dry, wet);
}
