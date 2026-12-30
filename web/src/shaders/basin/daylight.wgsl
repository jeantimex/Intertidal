/*
 * Where light comes from: the surroundings, which are a photograph of a sky and a landscape, and the sun.
 */

/// The surroundings, once around and from top to bottom. The smaller versions serve as blurred ones.
@group(1) @binding(5) var environmentTexture: texture_2d<f32>;
/// Repeats sideways.
@group(1) @binding(2) var wrapSampler: sampler;

/// Direction towards the sun.
const SUN = vec3f(0.19968, 0.84865, 0.48982);
/// Its light on a surface that faces it.
const SUNLIGHT = 5.0 * vec3f(1.0, 0.9204, 0.8288);
/// Share of the light that the plastic throws back.
const PLASTIC = vec3f(0.1908, 0.3342, 0.6038);

/// Light from the surroundings in a direction. `blur` halves the resolution with every whole number.
fn surroundings(direction: vec3f, blur: f32) -> vec3f {
  let uv = vec2f(0.5 - atan2(direction.y, direction.x) / (2.0 * PI), 0.5 - asin(clamp(direction.z, -1.0, 1.0)) / PI);
  return textureSampleLevel(environmentTexture, wrapSampler, uv, blur).rgb;
}

/// Two unit vectors that form a right angle with n and with each other.
fn tangents(n: vec3f) -> mat2x3f {
  let side = select(vec3f(1, 0, 0), vec3f(0, 0, 1), abs(n.z) < 0.9);
  let u = normalize(cross(side, n));
  return mat2x3f(u, cross(n, u));
}

// ---- Gloss ----

/// Share of light that plastic and ground mirror when seen from straight above.
const GLOSS = 0.0337;
const GROUND_ROUGHNESS = 0.5;

/// How strongly a rough surface mirrors a light from one direction (GGX), times the cosine of that light.
fn highlight(n: vec3f, toEye: vec3f, toLight: vec3f, roughness: f32) -> f32 {
  let halfway = normalize(toEye + toLight);
  let nl = max(dot(n, toLight), 0.0);
  let nv = max(dot(n, toEye), 1e-3);
  let nh = max(dot(n, halfway), 0.0);
  let a2 = pow(roughness, 4.0);
  let spread = nh * nh * (a2 - 1.0) + 1.0;
  let shape = a2 / (PI * spread * spread);
  let masking = 0.5 / (nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2) + 1e-5);
  let fresnel = GLOSS + (1.0 - GLOSS) * pow(1.0 - max(dot(halfway, toLight), 0.0), 5.0);
  return shape * masking * fresnel * nl;
}

/// The sun, mirrored by the ground.
fn ground_sun(p: vec3f, direction: vec3f) -> vec3f {
  if (hit_plastic(p, SUN, FAR).distance < FAR) {
    return vec3f(0);
  }
  return SUNLIGHT * highlight(vec3f(0, 0, 1), -direction, SUN, GROUND_ROUGHNESS);
}

/// The black, slightly glossy ground, as other things see it: without plastic mirrored in it.
fn ground_glow(p: vec3f, direction: vec3f) -> vec3f {
  // Mean share of light that a surface of this roughness mirrors at this angle, after Karis 2014.
  let steepness = max(-direction.z, 0.0);
  let r = GROUND_ROUGHNESS * vec4f(-1, -0.0275, -0.572, 0.022) + vec4f(1, 0.0425, 1.04, -0.04);
  let a = min(r.x * r.x, exp2(-9.28 * steepness)) * r.x + r.y;
  let share = GLOSS * (-1.04 * a + r.z) + 1.04 * a + r.w;
  let start = p + vec3f(0, 0, 2e-4);
  return share * surroundings(direction * vec3f(1, 1, -1), 5.0) + ground_sun(start, direction);
}
