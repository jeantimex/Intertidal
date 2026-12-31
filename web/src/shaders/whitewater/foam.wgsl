/*
 * Draws foam and bubble particles as small round sprites. Two pipelines use this file:
 *   vs + fs:               soft specks added up into the foam texture, from which the views build a sheet of foam
 *   vs_points + points:    crisp coloured dots, for the Particles view only
 *
 * When:   while rendering. The foam texture is drawn right after the water depth, the dots after shading.
 * Input:  whitewater through foamList (compact.wgsl), depthTexture. `view` and its helpers come from view.wgsl.
 * Output of fs: red = total coverage; green/blue = pore walls and centres; alpha = height of the tallest speck (blended with "max").
 */

/// All whitewater particles.
@group(0) @binding(3) var<storage, read> whitewater: array<Whitewater>;
/// Indices of the foam and bubbles to draw, one per instance.
@group(0) @binding(1) var<storage, read> foamList: array<u32>;
/// Height of the calm sea, see calmsea.wgsl.
@group(0) @binding(4) var<storage, read> calmSea: array<vec4f>;
/// Distance along each pixel's ray to the first visible surface, metres.
@group(0) @binding(2) var depthTexture: texture_2d<f32>;

/// Specks are drawn this many times wider than they are, and faint, so that neighbours melt together into sheets with
/// round edges.
override SOFT: f32 = 2.6;

/// What the vertex shader hands to the fragment shaders.
struct VertexOut {
  @builtin(position) position: vec4f, // clip space; in the fragment shader the pixel position
  @location(0) uv: vec2f, // position within the sprite, -1 to 1
  @location(1) @interpolate(flat) depthAlphaHeight: vec3f, // view depth in metres, opacity, height of its tiny bubble
  @location(2) @interpolate(flat) color: vec3f, // colour of the dot in the Particles view
  @location(3) @interpolate(flat) pore: vec4f, // soft footprint scale, pore radius in pixels, cap radius in pixels
}

/// One corner of one sprite. `points` selects the small dots of the Particles view.
fn sprite(vertex: u32, instance: u32, points: bool) -> VertexOut {
  let particle = whitewater[foamList[instance]];
  let isBubble = (particle.bits & 3u) == 2u;
  let id = whitewater_id(particle.bits);
  let speck = foam_corner(vertex);
  // Keep the bed centred on its cap when Lite scatters extra specks.
  let carriesCap = !isBubble && speck.x == 0u && cap_root(particle.bits) > 0.0;
  let place =
    seat_on_calm_sea(particle.position + particle.velocity * params.displayOffset, isBubble) + select(
      foam_scatter(id, speck.x, view.foamRadius),
      vec3f(0),
      points || carriesCap,
    );
  let projected = project_point(place); // pixel position, view depth
  let uv = vec2f(f32(speck.y & 1u), f32(speck.y >> 1u)) * 2.0 - 1.0;
  var out: VertexOut;
  let random = hash1(id + speck.x * 0x9e3779u);

  // Start outside the picture. Returning early then draws nothing.
  out.position = vec4f(2, 2, 2, 1);

  // The Particles view shows every particle once.
  if (points && speck.x > 0u) {
    return out;
  }

  // Off screen, with a margin for sprites that reach in from outside.
  if
    (is_off_block(particle.position)
      || projected.z < 0.1
      || any(projected.xy < vec2f(-40))
      || any(projected.xy > view.resolution + 40.0))
  {
    return out;
  }

  // Hidden behind a wave or too deep to show: skip it here, before it costs any pixels.
  if (!points && all(projected.xy >= vec2f(0)) && all(projected.xy < view.resolution)) {
    let margin = view.foamRadius * SOFT;
    if
      (projected.z - textureLoad(depthTexture, vec2i(projected.xy), 0).r * dot(
        pixel_ray(projected.xy),
        view.forward,
      ) > 4.0 * view.foamRadius + 0.03 + margin)
    {
      return out;
    }
  }

  // Radius in pixels, varied by 0.7 to 1.3, and at least one pixel. Dots are drawn at about a third of the true size.
  let softRadius = max(view.foamRadius * SOFT * (0.7 + 0.6 * random) / (projected.z * view.pixelSize), 1.0);
  let cap = select(0.0, pit_radius(particle.bits) * params.bubbleSize / (projected.z * view.pixelSize), carriesCap);
  let radius =
    select(
      max(softRadius, cap * mix(1.65, 2.65, smoothstep(1.0, 4.0, cap))),
      max(softRadius * 0.35 / SOFT, 0.8),
      points,
    );
  // In close-up, project the patch onto the water and stretch moving
  // foam along its flow. Keep the soft footprint round at rest overhead.
  var offset = uv;
  if (COVE && !points) {
    let flow = vec2f(dot(particle.velocity, view.right), -dot(particle.velocity, view.up));
    let speed2 = dot(flow, flow);
    let stretch =
      1.0 + mix(0.86, 0.22, smoothstep(2.0, 7.0, softRadius))
        * smooth_ramp(0.0, 0.38, speed2)
        * (1.0 - smoothstep(0.6, 2.0, cap));
    let along = flow * dot(uv, flow) / max(speed2, 1e-6);
    offset = along * stretch + (uv - along) / stretch;
    offset.y *= mix(0.2, 1.0, abs(pixel_ray(projected.xy).z));
  }
  out.uv = uv;
  out.position = vec4f((projected.xy + offset * radius) / view.resolution * vec2f(2, -2) + vec2f(-1, 1), 0.5, 1.0);

  // Specks fade out as the last 0.48 of their life runs down. Bubbles under water show less.
  let alpha = 0.62 * view.foamCover * min(particle.life * 2.1, 1.0) * select(1.0, 0.55, isBubble);
  out.depthAlphaHeight = vec3f(projected.z, alpha, 0.45 + 0.55 * fract(random * 57.0));

  let pore =
    select(
      0.0,
      (0.34 + 0.65 * random * random) * params.bubbleSize * 0.001 / (projected.z * view.pixelSize),
      !isBubble,
    );
  out.pore = vec4f(radius / softRadius, pore, cap, softRadius);

  // Particles view: foam from teal (old) to mint (fresh), bubbles blue.
  out.color =
    select(
      mix(vec3f(0.02, 0.55, 0.60), vec3f(0.75, 1.0, 0.95), min(particle.life * 0.5, 1.0)),
      vec3f(0.016, 0.18, 0.68),
      isBubble,
    ) * 0.30;
  return out;
}

/// Vertex shader for the soft specks of the foam texture.
@vertex
fn vs(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> VertexOut {
  return sprite(vertex, instance, false);
}

/// Vertex shader for the dots of the Particles view.
@vertex
fn vs_points(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> VertexOut {
  return sprite(vertex, instance, true);
}

/// One soft speck in the foam texture. Red is its coverage, added up into a sheet. Alpha is the speck itself as a
/// tiny crisp bubble, of which the highest wins.
@fragment
fn fs(in: VertexOut) -> @location(0) vec4f {
  // 1 in the middle, 0 at the rim of the disc.
  let falloff = 1.0 - dot(in.uv, in.uv);
  if (falloff <= 0.0) {
    discard;
  }

  // The depth texture holds distance along the ray. Its share along the viewing direction is the view depth.
  let surfaceDepth =
    textureLoad(depthTexture, vec2i(in.position.xy), 0).r * dot(pixel_ray(in.position.xy), view.forward);
  let behind = in.depthAlphaHeight.x - surfaceDepth;

  // Specks more than 3 cm in front of the surface do not belong to it. Those behind it fade out with depth: the
  // visible part drops to about a third every 7 mm.
  let seen =
    select(
      select(1.0, 0.0, behind < -0.03),
      exp(-(behind - view.foamRadius * 4.0) * 150.0),
      behind > view.foamRadius * 4.0,
    );

  // Let a cap carry a soft bed of fine foam beyond its rim without enlarging the underlying speck.
  let scale = in.pore.x;
  let r2 = dot(in.uv, in.uv) * scale * scale;
  let distance = sqrt(r2) * in.pore.w;
  let cap = in.pore.z;
  let resolved = smoothstep(1.0, 4.0, cap);
  let bed = resolved * (1.0 - smoothstep(0.6, mix(1.65, 2.65, resolved), distance / max(cap, 0.01)));
  let strength = in.depthAlphaHeight.y * seen;
  let disc = max(1.0 - r2, 0.0);
  let coverage = (0.58 * disc * disc + 0.95 * bed) * strength;
  let size = in.pore.y;
  let d = distance / max(size, 0.01);
  let pixelWidth = in.depthAlphaHeight.x * view.pixelSize;
  var pores = pore_light(d, size);
  if (size > 1.0) {
    let offset = vec2f(fract(in.depthAlphaHeight.z * 13.0), fract(in.depthAlphaHeight.z * 31.0)) - 0.5;
    let second = length(in.uv * scale - offset) * in.pore.w * 1.45;
    if (second < distance) {
      pores = pore_light(second / size, size / 1.45);
    }
  }
  if (bed > 0.0 && pixelWidth < 0.00125) {
    let offset = in.depthAlphaHeight.z * vec2f(0.005, 0.003);
    pores += cap_flecks(in.uv * (in.pore.w * scale * pixelWidth) + offset, pixelWidth, bed);
  }
  let core = 1.0 - r2 * (SOFT / 1.15) * (SOFT / 1.15);
  return
    vec4f(
      coverage,
      pores * strength,
      sqrt(max(core, 0.0)) * in.depthAlphaHeight.z * min(in.depthAlphaHeight.y * 1.8, 1.0) * seen,
    );
}

/// One dot in the Particles view. Colours are added up, so crowded places glow.
@fragment
fn points(in: VertexOut) -> @location(0) vec4f {
  // Only right of the divider, where this view is shown.
  if (view_mode_at(in.position.xy) != 2.0) {
    discard;
  }

  // Bubbles are shown up to 25 cm behind the surface, which the finished picture would hide.
  let surfaceDepth =
    textureLoad(depthTexture, vec2i(in.position.xy), 0).r * dot(pixel_ray(in.position.xy), view.forward);
  if (dot(in.uv, in.uv) > 1.0 || in.depthAlphaHeight.x > surfaceDepth + 0.25) {
    discard;
  }
  return vec4f(in.color, 0);
}
