/*
 * The look of stone: the basalt of Inlet and the granite and pebbles of Cove. Glacier uses ice.wgsl instead, which has the
 * same functions.
 *
 * This file has no entry point. It needs rockfield.wgsl, pebbles.wgsl, mineral.wgsl, view.wgsl and common.wgsl.
 * Numbers without an explanation were tuned by eye.
 */

/// What a point on the rock looks like when dry and when wet.
struct Look {
  dry: vec3f,
  wet: vec3f,
}

/// Base colour (albedo) of dry rock. `roughness` is 0 on smooth slabs and 1 on rough crust (see `rough_mask`).
fn rock_albedo(p: vec3f, roughness: f32) -> vec3f {
  // Large patches, and fine grain on top of them.
  let patches = fbm(p * 11.0 + 2.0, 3);
  let grain = fbm(p * 60.0, 2);

  // Smooth slabs are blue-grey, crust is nearly black with a hint of brown. Both vary between a dark and a light
  // tone.
  let slabColor =
    mix(vec3f(0.050, 0.056, 0.072), vec3f(0.096, 0.103, 0.122), smooth_ramp(-0.3, 0.4, patches + 0.5 * grain));
  let crustColor =
    mix(vec3f(0.020, 0.021, 0.023), vec3f(0.052, 0.050, 0.043), smooth_ramp(-0.1, 0.5, grain + 0.4 * patches));

  // Here and there a warm brown stain, at most 35 % strong.
  return
    mix(
      mix(slabColor, crustColor, roughness),
      vec3f(0.095, 0.068, 0.045),
      0.35 * smooth_ramp(0.25, 0.5, fbm(p * 7.0 + 30.0, 2)),
    );
}

/// A cheap estimate of the light coming from a point on the rock, for rock seen in or through water.
///
/// It leaves out shadows, occlusion, fine relief and highlights, which are hard to make out there anyway.
fn rock_color_coarse(p: vec3f) -> vec3f {
  let normal = rock_normal(p, 0.006);

  // The same mask as `rough_mask` in terrain.wgsl, with one octave less.
  let roughness = smooth_ramp(-0.12, 0.16, fbm(p * vec3f(3.2, 4.6, 6.0) + vec3f(7, 1, 3), 3));
  let albedo = rock_albedo(p, roughness) * (0.75 + 0.35 * noise(p * 95.0));

  // Light from the sky plus diffuse sunlight.
  return
    albedo * 0.75 * (ambient_light(normal) * 0.55 + view.sunColor * (max(dot(normal, view.sunDirection), 0.0) * 0.25));
}

/// Full shading of a visible point, dry and wet.
///
/// `normal` includes the relief, `grainNormal` the finest grain as well. `occlusion` is the share of the sky the point
/// sees, `sunVisibility` the share of the sun. `cavity` is low in hollows of the relief; stone has it in `occlusion`.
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

  // Dry rock: diffuse light of sky and sun, plus a faint, broad highlight.
  let albedo = rock_albedo(p, roughness) * (1.0 + 0.3 * noise(p * 800.0));
  let diffuseLight =
    ambient_light(grainNormal) * occlusion + view.sunColor * (max(
      dot(grainNormal, view.sunDirection),
      0.0,
    ) * sunVisibility);
  var dry =
    albedo * 0.52 * diffuseLight + view.sunColor * (sunVisibility
      * ggx(grainNormal, toEye, view.sunDirection, 0.55)
      * 0.035);

  // Wet rock is darker, because light trapped in the water film meets the rock more than once. The film itself
  // reflects the sky. Schlick's formula gives how much; 0.022 is close to the reflectance of water seen straight
  // on.
  let filmNormal = normalize(normal * 0.2 + grainNormal * 0.8);
  let reflected = reflect(rayDirection, filmNormal);
  var wet =
    albedo * 0.22 * diffuseLight + sky_color(reflected) * (schlick(dot(filmNormal, toEye), 0.022)
      * occlusion
      * smooth_ramp(-0.25, 0.35, dot(reflected, normal))
      * 0.6);

  if (COVE) {
    // Pale granite on the exposed facet. Wet stone at the waterline stays dark.
    let granite = smooth_ramp(0.99, 1.065, p.x) * smooth_ramp(1.36, 1.32, p.x) * smooth_ramp(1.31, 1.22, p.y);
    let fissure = smooth_ramp(0.47, 0.48, p.z - 0.56 * (p.x - 1.3) + 0.007 * noise(p * 35.0));
    let vein = mix(1.0, fissure, smooth_ramp(1.16, 1.23, p.x));
    let speckle = 0.89 + 0.83 * noise(p * vec3f(490, 350, 209));
    let mineral = vec3f(0.21, 0.20, 0.19) * granite * smooth_ramp(0.36, 0.535, p.z) * speckle * vein;
    let sheen =
      view.sunColor * (granite
        * vein
        * smooth_ramp(0.355, 0.51, p.z)
        * sunVisibility
        * 0.061
        * ggx(grainNormal, toEye, view.sunDirection, 0.19));
    dry += mineral * diffuseLight * 0.79 + sheen;
    wet += mineral * diffuseLight * 0.34 + sheen * 0.7;
  }
  // Glints: divide space into cells of about 2 mm with warped borders, and give each one a facet with a random
  // tilt. Those that happen to mirror the sun into the eye light up.
  let facetPosition = p * 430.0 + vec3f(noise(p * 300.0), noise(p * 300.0 + 9.0), noise(p * 300.0 + 19.0)) * 0.9;
  let facetCell = vec3i(floor(facetPosition));
  let facetHash = hash3(facetCell.x, facetCell.y, facetCell.z);

  // Three groups of 10 bits of the hash, each turned into a number from -1 to 1.
  let facetTilt = vec3f(vec3u(facetHash & 1023u, (facetHash >> 10u) & 1023u, (facetHash >> 20u) & 1023u)) / 511.5 - 1.0;
  let facetNormal = normalize(normal * 0.8 + grainNormal * 0.2 + facetTilt * 0.45);
  let fresnel = schlick(dot(normalize(toEye + view.sunDirection), toEye), 0.025);

  // Sharp highlights on the facets and a softer one on the film, only in patches. The cap keeps single pixels from
  // outshining everything when the picture is averaged.
  wet +=
    min(
      view.sunColor * (max(sunVisibility, 0.55)
        * select(1.0, 0.31, COVE)
        * smooth_ramp(-0.25, 0.35, noise(p * 21.0))
        * (ggx(facetNormal, toEye, view.sunDirection, 0.05) * 0.9 + ggx(
          filmNormal,
          toEye,
          view.sunDirection,
          0.25,
        ) * 0.14)
        * fresnel),
      vec3f(9),
    );
  if (COVE) {
    let shade = 1.0 - smooth_ramp(0.95, 1.09, p.x) * smooth_ramp(1.36, 1.30, p.x);
    let fill = vec3f(0.038, 0.050, 0.067) * view.skyLight * (0.32 + 0.68 * shade) * occlusion;
    wet = wet * (1.0 - 0.62 * shade) + fill;
    dry += fill;
    if (p.z < 0.30) {
      let stone = pebble_bed(p.xy);
      if (p.z < stone.height + 0.009) {
        dry = pebble_color(p, toEye, normal, stone, vec3f(sunVisibility), 0.0, view.sunDirection);
        wet = pebble_color(p, toEye, normal, stone, vec3f(sunVisibility), 1.0, view.sunDirection);
      }
    }
  }
  return Look(dry, wet);
}
