/*
 * The picture of the basin demo. For every pixel it follows light backwards: through the water, where each surface
 * bends it and mirrors a part, until it ends on plastic, on the ground or in the surroundings.
 *
 * Clear water has no colour of its own. Everything one sees in it is something else, bent or mirrored, so there are no
 * shortcuts here: the surface has to be crossed again and again.
 */

/// Light from all around on the plastic (bounce.wgsl).
@group(1) @binding(6) var<storage, read> bounceSums: array<vec4f>;
/// Sunlight on the plastic that came through water (photons.wgsl).
@group(1) @binding(7) var<storage, read> photonSums: array<u32>;

/// Water surfaces that a ray may cross.
const MOST_CROSSINGS = 8;
/// Of the light that matt plastic sends up through water, the surface throws this share back down.
const TRAPPED = 0.475;
/// Brightest sunlight behind water, relative to the open sun.
const BRIGHTEST = 2.5;

/// Light that arrives at a place on the plastic from all around.
fn bounced_light(face: u32, uv: vec2f) -> vec3f {
  let place = clamp(uv * f32(BOUNCE_TILE) - 0.5, vec2f(0), vec2f(f32(BOUNCE_TILE) - 1.001));
  let base = vec2u(place);
  let f = place - vec2f(base);
  let first = (face * BOUNCE_TILE + base.y) * BOUNCE_TILE + base.x;
  let low = mix(bounceSums[first], bounceSums[first + 1u], f.x);
  let high = mix(bounceSums[first + BOUNCE_TILE], bounceSums[first + BOUNCE_TILE + 1u], f.x);
  let sum = mix(low, high, f.y);
  return PI * sum.xyz / max(sum.w, 1.0);
}

/// Sunlight at a place on the plastic that came through water, smoothed over 3 x 3 texels.
fn sun_through_water(face: u32, uv: vec2f) -> vec3f {
  let size = f32(PHOTON_TILE);
  let place = clamp(uv * size, vec2f(1), vec2f(size - 1.01));
  let texel = vec2u(place);
  let f = place - vec2f(texel) - 0.5;
  let weights = array(0.5 * (0.5 - f) * (0.5 - f), 0.75 - f * f, 0.5 * (0.5 + f) * (0.5 + f));
  var sum = 0.0;
  for (var i = 0u; i < 9u; i++) {
    let offset = vec2u(i % 3u, i / 3u);
    let other = min(texel + offset - 1u, vec2u(PHOTON_TILE - 1u));
    let index = (face * PHOTON_TILE + other.y) * PHOTON_TILE + other.x;
    sum += weights[offset.x].x * weights[offset.y].y * f32(photonSums[index]);
  }
  let texelArea = faces[face].area / (size * size);
  let light = sum / 4096.0 * shot.photonSpacing * shot.photonSpacing / texelArea;
  // A drop in the air gathers the sun in a spot smaller than a texel. That would only flicker.
  return SUNLIGHT * min(light, BRIGHTEST);
}

/// Sunlight on a surface that is not in the shadow of plastic. Water in the way counts as shadow, because its light is
/// in the photon map.
fn direct_sun(p: vec3f, n: vec3f, checkWater: bool) -> f32 {
  let sunny = dot(n, SUN);
  if (sunny <= 0.0 || hit_plastic(p, SUN, FAR).distance < FAR) {
    return 0.0;
  }
  if (checkWater && (water_density(p) > WATER_EDGE || hit_water(p, SUN, FAR, false, 0.0) < FAR)) {
    return 0.0;
  }
  return sunny;
}

/// Light of plastic without its gloss.
fn matt_plastic(hit: Hit, p: vec3f, n: vec3f, inWater: bool, careful: bool) -> vec3f {
  var light = bounced_light(hit.face, hit.uv) + SUNLIGHT * direct_sun(p + n * 2e-4, n, careful);
  if (careful) {
    light += sun_through_water(hit.face, hit.uv);
  }
  var color = PLASTIC;
  if (inWater) {
    // Under water plastic looks darker and more colourful, like anything wet: a part of its light is mirrored back at
    // the surface and hits it again.
    color *= 0.934 / (WATER_INDEX * WATER_INDEX) / (1.0 - TRAPPED * PLASTIC);
  }
  return color * light / PI;
}

/// Normal of the plastic on the side a ray comes from.
fn plastic_normal(face: u32, direction: vec3f) -> vec3f {
  let n = faces[face].normal;
  return select(n, -n, dot(n, direction) > 0.0);
}

/// What a glossy surface mirrors, as the mean of a few directions. `jitter` turns them, by up to
/// one full turn for 1.
fn gloss(p: vec3f, n: vec3f, direction: vec3f, roughness: f32, count: u32, blur: f32, jitter: f32) -> vec3f {
  let frame = tangents(n);
  let toEye = -direction;
  let a = roughness * roughness;
  let local = vec3f(dot(toEye, frame[0]), dot(toEye, frame[1]), max(dot(toEye, n), 1e-3));
  // Pick facets that the eye can see, in proportion to how much of them it sees (Dupuy and Benyoub 2023).
  let stretched = normalize(vec3f(a * local.xy, local.z));
  var sum = vec3f(0);
  for (var i = 0u; i < count; i++) {
    let angle = 2.0 * PI * fract(jitter + f32(i) * 0.618034);
    let z = 1.0 - (f32(i) + 0.5) / f32(count) * (1.0 + stretched.z);
    let ring = sqrt(max(1.0 - z * z, 0.0));
    let cap = vec3f(ring * cos(angle), ring * sin(angle), z) + stretched;
    let facet = normalize(vec3f(a * cap.xy, max(cap.z, 1e-4)));
    let halfway = frame * facet.xy + n * facet.z;
    let out = reflect(direction, halfway);
    let nl = dot(out, n);
    if (nl <= 0.0) {
      continue;
    }
    let a2 = a * a;
    let masking = 2.0 * nl / (nl + sqrt(a2 + (1.0 - a2) * nl * nl));
    let fresnel = GLOSS + (1.0 - GLOSS) * pow(1.0 - max(dot(toEye, halfway), 0.0), 5.0);
    let hit = hit_plastic(p, out, FAR);
    var light = vec3f(0);
    if (hit.distance < FAR) {
      let there = p + out * hit.distance;
      light = matt_plastic(hit, there, plastic_normal(hit.face, out), false, false);
    } else if (out.z > 0.0) {
      light = surroundings(out, blur);
    } else {
      light = ground_glow(p + out * hit_ground(p, out), out);
    }
    sum += light * fresnel * masking;
  }
  return sum / f32(count);
}

/// The black, slightly glossy ground, seen directly.
fn ground(p: vec3f, direction: vec3f, jitter: f32) -> vec3f {
  let n = vec3f(0, 0, 1);
  let start = p + n * 2e-4;
  return gloss(start, n, direction, GROUND_ROUGHNESS, 32u, 4.0, jitter) + ground_sun(start, direction);
}

/// What the water mirrors, or what is seen past it: like the picture itself, but without more water.
fn simple_scene(origin: vec3f, direction: vec3f) -> vec3f {
  let hit = hit_plastic(origin, direction, FAR);
  let floorDistance = hit_ground(origin, direction);
  if (hit.distance < floorDistance) {
    return matt_plastic(hit, origin + direction * hit.distance, plastic_normal(hit.face, direction), false, false);
  }
  if (floorDistance < FAR) {
    return ground_glow(origin + direction * floorDistance, direction);
  }
  return surroundings(direction, 0.0);
}

/// Everything seen along a ray from the eye.
fn look(eye: vec3f, view: vec3f, jitter: f32) -> vec3f {
  var origin = eye;
  var direction = view;
  var inside = false;
  var share = 1.0;
  var color = vec3f(0);

  for (var i = 0; i < MOST_CROSSINGS; i++) {
    let hit = hit_plastic(origin, direction, FAR);
    let floorDistance = hit_ground(origin, direction);
    let solid = min(hit.distance, floorDistance);
    let skipped = select(0.0, 0.5 * params.voxel, i > 0);
    let water = hit_water_before(origin, direction, hit, solid, inside, skipped);

    if (water >= solid) {
      if (solid >= FAR) {
        return color + share * surroundings(direction, 0.0);
      }
      let p = origin + direction * solid;
      if (floorDistance < hit.distance) {
        // Under a puddle it is seen as from above the water, a little darker, because it is wet.
        return
          color + share * select(ground(p, direction, jitter), 0.7 * ground(p, view, jitter), inside && view.z < 0.0);
      }
      let n = plastic_normal(hit.face, direction);
      color += share * matt_plastic(hit, p, n, inside, true);
      if (!inside) {
        // Its polish is uneven.
        let polish = 0.5 + 0.5 * fbm(p * 8.7 + 20.0, 3);
        let roughness = mix(0.12, 1.0, clamp((polish - 0.301) / 0.699, 0.0, 1.0));
        let start = p + n * 2e-4;
        color += share * gloss(start, n, direction, roughness, 14u, 2.0 + 3.0 * roughness, 0.0);
        color += share * SUNLIGHT * highlight(n, -direction, SUN, roughness) * step(1e-6, direct_sun(start, n, true));
      }
      return color;
    }

    let p = origin + direction * water;
    let n = water_normal(p);
    let bent = bend(direction, n, inside);
    if (!inside) {
      let out = reflect(direction, select(n, -n, dot(n, direction) > 0.0));
      if (share * bent.mirrored > 0.004) {
        color += share * bent.mirrored * simple_scene(p + n * params.voxel, out);
      }
      share *= 1.0 - bent.mirrored;
    }
    origin = p;
    direction = bent.direction;
    inside = bent.inside;
  }
  return color + share * simple_scene(origin, direction);
}

/// Brightness on the screen for light of 2^-10, 2^-9.49 and so on: a curve like that of film, with strong contrast.
const FILM =
  array<f32, 32>(
    0,
    0.001,
    0.002,
    0.004,
    0.008,
    0.012,
    0.02,
    0.034,
    0.052,
    0.079,
    0.114,
    0.165,
    0.231,
    0.318,
    0.416,
    0.522,
    0.624,
    0.718,
    0.796,
    0.859,
    0.906,
    0.937,
    0.961,
    0.976,
    0.985,
    0.992,
    0.996,
    0.998,
    1,
    1,
    1,
    1,
  );

fn develop(light: f32) -> f32 {
  let place = clamp((log2(max(light, 1e-5)) + 10.0) * (63.0 / 32.0), 0.0, 30.999);
  let i = u32(place);
  var film = FILM;
  return mix(film[i], film[i + 1u], fract(place));
}

@fragment
fn main(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
  // Interleaved gradient noise: neighbouring pixels get values that are far apart.
  let random = fract(52.9829189 * fract(dot(floor(pixel.xy), vec2f(0.06711056, 0.00583715))));
  var sum = vec3f(0);
  for (var i = 0u; i < shot.samples; i++) {
    let offset = select(fract(f32(i) * vec2f(0.7548777, 0.5698403) + 0.25), vec2f(0.5), shot.samples == 1u);
    let place = (floor(pixel.xy) + offset) / shot.resolution * vec2f(2, -2) + vec2f(-1, 1);
    let direction =
      normalize(shot.forward + shot.tanHalfHeight * (place.x * shot.aspect * shot.right + place.y * shot.up));
    // A single glint must not outshine all other samples of its pixel.
    sum += min(look(shot.eye, direction, fract(random + f32(i) * 0.38)), vec3f(12));
  }
  let light = sum / f32(shot.samples);
  let noise = (random - 0.5) / 255.0;
  return vec4f(vec3f(develop(light.r), develop(light.g), develop(light.b)) + noise, 1);
}
