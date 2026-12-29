/*
 * Draws the bubbles of the foam, close up.
 *
 * Every foam particle is either a small patch of fine bubbles or one larger bubble with a collar of fine ones
 * (domesize.wgsl). Patches overlap, and the depth buffer keeps the nearest bubble at each pixel, so foam looks like what
 * it is: bubbles pressed together, each cutting into its neighbours. The water in front hides what is below the waterline.
 *
 * The fine bubbles have submillimetre radii. They blur into an even white, in which wider, clear ones stand out. Where
 * the foam ends is not decided here but by the soft film of foam in shade.wgsl.
 *
 * A large bubble needs other foam around it. On its own it is drawn as a patch too, and it grows as foam gathers, so
 * no big clear balls drift about on open water. It needs quiet water as well: a crash breaks it up.
 *
 * When:   while rendering, after the water and foam passes and before shading.
 * Input:  whitewater through domeList (compact.wgsl), foamLayers, depthTexture. `view` and its helpers come from
 *         view.wgsl.
 * Output: one texture for shade.wgsl. xyz: normal scaled by 1 + collar weight. w: its radius in pixels, negative for a fine one, and
 *         0 where there is no bubble.
 */

/// All whitewater particles.
@group(0) @binding(1) var<storage, read> whitewater: array<Whitewater>;
/// Indices of the foam particles, one per instance.
@group(0) @binding(2) var<storage, read> domeList: array<u32>;
/// Distance along each pixel's ray to the first visible surface, metres.
@group(0) @binding(3) var depthTexture: texture_2d<f32>;
/// Foam per area on the flat map, 1 = one closed layer (raft.wgsl).
@group(0) @binding(4) var<storage, read> foamLayers: array<f32>;

/// Smoothed coverage of the visible film, including gaps between patches.
@group(0) @binding(5) var foamWideTexture: texture_2d<f32>;
@group(0) @binding(6) var normalTexture: texture_2d<f32>;
/// Height of the calm sea, see calmsea.wgsl.
@group(0) @binding(7) var<storage, read> calmSea: array<vec4f>;

/// Distance from the middle of a cluster to its edge, in radii of a bubble of average size.
const CLUSTER_REACH = 3.9;

/// Distance from the middle of a large bubble to the edge of the collar of finer ones around it, in its radii.
const COLLAR_REACH = 1.9;

/// Clear bubbles of middling size in each patch.
const DOTS = 3u;

/// What the vertex shader hands to the fragment shader.
struct VertexOut {
  @builtin(position) position: vec4f, // clip space; in the fragment shader the pixel position
  @location(0) @interpolate(flat) sphere: vec4f, // centre seen from the eye, and radius of a bubble in w; metres
  @location(1) @interpolate(flat) up: vec3f, // normal of the water below
  @location(2) @interpolate(flat) turn: vec3f, // rotation (cos, sin) and spacing scale of the fine bubbles
  @location(3) @interpolate(flat) seed: u32, // makes every patch different
  @location(4) @interpolate(flat) fine: f32, // size of the fine bubbles; for a cluster the same as the radius
}

// Interpolate across map cells so caps do not jump in size as a raft drifts.
fn local_layers(position: vec2f) -> f32 {
  let size = params.foamMapSize;
  let p = clamp(position / params.foamMapCell - 0.5, vec2f(0), vec2f(size - 1u));
  let cell = min(vec2u(p), size - 2u);
  let t = p - vec2f(cell);
  let i = cell.y * size.x + cell.x;
  let j = i + size.x;
  return mix(mix(foamLayers[i], foamLayers[i + 1u], t.x), mix(foamLayers[j], foamLayers[j + 1u], t.x), t.y);
}

// For submillimetre bubbles the difference of two squared distances
// can round to zero. In close-up measure from the ray directly.
fn ray_offset_squared(centre: vec3f, ray: vec3f, along: f32) -> f32 {
  let offset = centre - ray * along;
  return select(dot(centre, centre) - along * along, dot(offset, offset), COVE);
}

// A large cap needs a collar of foam on every side. Probe beyond its rim
// so it shrinks before it crosses the edge of a patch or a hole in the film.
fn cap_support(projected: vec3f, radius: f32) -> f32 {
  let reach = vec2f(1.95 * radius / (projected.z * view.pixelSize), 0);
  let offsets = array(reach, -reach, reach.yx, -reach.yx);
  var weakest = 3.0;
  var total = 0.0;
  for (var i = 0; i < 4; i++) {
    let uv = (projected.xy + offsets[i]) / view.resolution;
    // Green excludes submerged bubbles and the candidates themselves.
    let fine = textureSampleLevel(foamWideTexture, linearSampler, uv, 0.0).g;
    weakest = min(weakest, fine);
    total += min(3.0, fine);
  }
  return smooth_ramp(0.50, 1.15, weakest) * smooth_ramp(0.86, 1.55, total * 0.25);
}

/// One corner of the square that covers a bubble or cluster. It also seats them on the drawn surface.
@vertex
fn vs(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> VertexOut {
  // Start outside the picture. Returning early then draws nothing.
  var out: VertexOut;
  out.position = vec4f(2, 2, 2, 1);

  var particle = whitewater[domeList[instance]];
  let speck = foam_corner(vertex);
  let id = whitewater_id(particle.bits);
  particle.position =
    seat_on_calm_sea(particle.position + particle.velocity * params.displayOffset, false) + foam_scatter(
      id,
      speck.x,
      view.foamRadius,
    );
  let projected = project_point(particle.position); // pixel position, view depth
  if (projected.z < 0.1 || any(projected.xy < vec2f(0)) || any(projected.xy >= view.resolution)) {
    return out;
  }

  // How much foam is around: 0 for none, 1 inside a raft.
  let mapCell = min(vec2u(max(particle.position.xy, vec2f(0)) / params.foamMapCell), params.foamMapSize - 1u);
  var layers = foamLayers[mapCell.y * params.foamMapSize.x + mapCell.x];
  if (COVE) {
    layers = local_layers(particle.position.xy);
  }
  let company = smooth_ramp(0.25, 0.70, layers);

  // A patch shrinks as its foam runs out of life. Whether it shows at all is up to the film of foam (shade.wgsl).
  // A large bubble grows with its company. While it is small it is a cluster like the others.
  let fine = patch_radius(id, particle.life);
  var single = dome_radius(particle.bits, particle.life) * company;
  if (COVE) {
    // Density attenuates a cap after its size is chosen. Changing the
    // cutoff before the fifth power makes entire groups pop in and out.
    let size = cove_cap_size(id);
    let bead = cove_bead(size, particle.life);
    let crowd = smooth_ramp(0.48, 1.35, layers);
    single = max(single, bead * (1.0 - 0.44 * crowd)) * smooth_ramp(0.05, 0.32, layers);
    if (single >= fine && speck.x == 0u) {
      // Only the largest caps grow, and only where a dense patch can
      // surround the cap with fine foam. Keep the probe radius independent of growth.
      let growth = 0.20 * smooth_ramp(0.88, 1.0, size) * smooth_ramp(0.35, 0.95, layers);
      let support = cap_support(projected, single);
      single *= support * (1.0 + growth * smooth_ramp(0.40, 1.0, support));
    }
  }
  // Only the first speck of a particle can be its large bubble. The others are the fine foam around it.
  let isCluster = single < fine || speck.x > 0u;
  var radius = select(single, fine, isCluster);

  // Seat it on the surface that is drawn, which the particle itself only follows to within a cell or so.
  let rayDir = pixel_ray(projected.xy);
  var surfaceDistance = textureLoad(depthTexture, vec2i(projected.xy), 0).r;
  var up = vec3f(0, 0, 1);
  if (COVE) {
    // A depth texel lies on the pixel-centre ray. Move to the bubble's
    // subpixel ray along the local tangent plane, except at silhouettes.
    let n = textureSampleLevel(normalTexture, linearSampler, projected.xy / view.resolution, 0.0).xyz;
    let facing = -dot(n, rayDir);
    let centreRay = pixel_ray(floor(projected.xy) + 0.5);
    let correction = dot(n, rayDir - centreRay) / max(facing, 0.12);
    surfaceDistance *= 1.0 + correction * smooth_ramp(0.10, 0.32, facing);
    up = normalize(mix(up, n, 0.55 * smooth_ramp(0.0, 0.55, n.z)));
  }
  let surfacePoint = view.eye + rayDir * surfaceDistance;

  // Shrink it to nothing where the drawn surface is far from the particle: then something else is in front of it.
  radius *=
    (1.0 - smooth_ramp(
      0.6 * params.dx,
      1.8 * params.dx,
      abs(surfacePoint.z - particle.position.z),
    )) * (1.0 - smooth_ramp(0.03, 0.06, distance(surfacePoint, particle.position)));

  // Too small to be more than a dot. The soft speck of the same particle covers that case.
  let radiusPixels = radius / (projected.z * view.pixelSize);
  if (radiusPixels < 0.7) {
    return out;
  }
  let reach = select(COLLAR_REACH, CLUSTER_REACH, isCluster);

  if (!COVE) {
    // Slope of the water around it: two surface points next to the bubble, to the right and below on the screen.
    let probe = vec2f(max(radiusPixels * reach, 2.0), 0);
    let lastPixel = vec2f(view.resolution) - 1.0;
    let pixelRight = clamp(projected.xy + probe.xy, vec2f(0), lastPixel);
    let pixelBelow = clamp(projected.xy + probe.yx, vec2f(0), lastPixel);
    let edgeRight =
      pixel_ray(pixelRight) * textureLoad(depthTexture, vec2i(pixelRight), 0).r - rayDir * surfaceDistance;
    let edgeBelow =
      pixel_ray(pixelBelow) * textureLoad(depthTexture, vec2i(pixelBelow), 0).r - rayDir * surfaceDistance;

    // Their cross product is the normal, turned towards the eye. If one of the points lies on another surface further
    // back, the slope would be nonsense, and straight up is used instead.
    if (max(length(edgeRight), length(edgeBelow)) < 6.0 * radius * reach) {
      let normal = cross(edgeRight, edgeBelow);
      up = normalize(normal * -sign(dot(normal, rayDir)) + 1e-12);
    }
  }

  // Sink it into the water, along that slope. Large bubbles float as flat domes, fine ones are nearly whole balls.
  let centre = surfacePoint - up * (select(dome_sink(), 0.22, isCluster) * radius);
  let projectedCentre = project_point(centre);

  let uv = vec2f(f32(speck.y & 1u), f32(speck.y >> 1u)) * 2.0 - 1.0;
  let seed = id + speck.x * 0x9e3779u;
  let angle = 6.2832 * hash1(seed ^ 0x77a1u);
  out.sphere = vec4f(centre - view.eye, radius);
  out.up = up;
  out.seed = seed;
  out.fine = select(fine, radius, isCluster);
  // Keep the scale with the particle as the patch drifts and turns.
  let scale = select(1.0, 0.84 + 0.46 * hash1(id ^ 0x4673u), COVE);
  out.turn = vec3f(cos(angle), sin(angle), scale);

  // The square is a little larger than the ball: perspective stretches a sphere, and its edge must not be cut.
  out.position =
    vec4f(
      (projectedCentre.xy + uv * (radiusPixels * reach * 1.08 + 1.0)) / view.resolution * vec2f(2, -2) + vec2f(-1, 1),
      0.5,
      1.0,
    );
  return out;
}

/// Results of the fragment shader.
struct Out {
  @location(0) n: vec4f, // normal; radius in pixels (see top)
  @builtin(frag_depth) z: f32, // depth, so that the nearer of two bubbles wins
}

/// The bubble of a patch that is seen at a point. Lengths are in cells of the grid.
struct Packed {
  height: f32, // distance from the plane towards the eye; 0 where there is none
  radius: f32, // of the bubble
  slope: vec2f, // sideways part of its normal
}

/// Jitter one centre per grid cell. Search around the projected caps, keeping
/// the first intersection on the way from the camera to the water plane.
/// With zero tangential eye direction this reduces to the highest hemisphere.
fn packed_bubbles(point: vec2f, eye: vec2f, inner: f32, outer: f32, seed: u32) -> Packed {
  var best = Packed(0.0, 1.0, vec2f(0));
  let square = vec2i(floor(point + 0.48 * eye));
  for (var i = 0; i < 9; i++) {
    let cell = square + vec2i(i % 3, i / 3) - 1;
    let random = hash3(cell.x, cell.y, i32(seed & 0xffffu));
    let centre = vec2f(cell) + 0.2 + 0.6 * vec2f(hash1(random), hash1(random + 1u));

    // The outer limit differs from bubble to bubble, which makes the edge of the patch uneven.
    let size = hash1(random + 2u);
    let place = length(centre);
    if (place < inner || place > outer * (1.0 - 0.3 * hash1(random + 3u))) {
      continue;
    }
    let radius = select(0.62 + 0.42 * size * size, 0.44 + 0.41 * size * size, COVE);
    let away = point - centre;
    // Intersect the viewing ray in local cell units. The nearest cap
    // occludes its neighbours even when the camera skims the water.
    let along = -dot(away, eye);
    let chord = radius * radius - dot(away, away) + along * along;
    if (chord <= 0.0) {
      continue;
    }
    let height = select(chord, along + sqrt(chord), COVE);
    if (height > best.height) {
      best = Packed(height, radius, (away + height * eye) / radius);
    }
  }
  if (!COVE) {
    best.height = sqrt(best.height);
  }
  return best;
}

// Test a cap against the water plane. A miss has zero radius.
fn hit_cap(centre: vec3f, radius: f32, up: vec3f, ray: vec3f, surface: f32) -> Out {
  let along = dot(centre, ray);
  let chord = radius * radius - ray_offset_squared(centre, ray, along);
  let distance = along - sqrt(max(chord, 0.0));
  let offset = ray * distance - centre;
  if (chord > 0.0 && dot(offset, up) > dome_sink() * radius && distance <= surface + 0.5 * radius) {
    // Pull the cap forward in the depth buffer to displace the fine film.
    return Out(vec4f(offset / radius, radius / (distance * view.pixelSize)), (distance - 1.2 * radius) / 60.0);
  }
  return Out(vec4f(0), 1.0);
}

/// A large bubble is intersected exactly. Around it, and in clusters, fine bubbles are packed on the plane of the water.
@fragment
fn fs(in: VertexOut) -> Out {
  let rayDir = pixel_ray(in.position.xy);
  let surfaceDistance = textureLoad(depthTexture, vec2i(in.position.xy), 0).r;
  let radius = in.sphere.w;
  let isCluster = in.fine == radius;

  // The centre of a large bubble lies below the water, so this is the point of the water above it.
  let middle = in.sphere.xyz + in.up * select(dome_sink() * radius, 0.0, isCluster);

  if (!isCluster) {
    let cap = hit_cap(in.sphere.xyz, radius, in.up, rayDir, surfaceDistance);
    if (cap.n.w > 0.0) {
      return cap;
    }
  }

  // Two directions along the water, turned at random.
  let side = normalize(cross(in.up, select(view.forward, vec3f(0, 1, 0), COVE)) + 1e-6);
  let ahead = cross(side, in.up);
  let axisX = side * in.turn.x + ahead * in.turn.y;
  let axisY = ahead * in.turn.x - side * in.turn.y;

  // Where the ray meets the plane of the water.
  let facing = max(-dot(rayDir, in.up), 0.05);
  let hitDistance = -dot(middle, in.up) / facing;
  let offset = rayDir * hitDistance - middle;
  // Leave room for distinct bubble walls where the film touches a cap.
  let collar = COVE && !isCluster;
  let cell = bead_spacing(params.bubbleSize) * in.turn.z;
  let point = vec2f(dot(offset, axisX), dot(offset, axisY)) / cell;

  // A cluster is a round patch. A large bubble wears a collar: the fine bubbles touch the circle where the cap meets the film.
  // Limit the projected search distance at grazing angles to our 3x3 neighbourhood.
  let tangent = -vec2f(dot(rayDir, axisX), dot(rayDir, axisY));
  let eye = select(vec2f(0), tangent * smooth_ramp(0.08, 0.48, facing), COVE);
  let packed =
    packed_bubbles(
      point,
      eye,
      select(sqrt(1.0 - dome_sink() * dome_sink()) * radius / cell, 0.0, isCluster),
      select(COLLAR_REACH * radius, CLUSTER_REACH * radius, isCluster) / cell,
      in.seed,
    );
  let flatness = sqrt(max(1.0 - dot(packed.slope, packed.slope), 0.0));
  var normal = axisX * packed.slope.x + axisY * packed.slope.y + in.up * flatness;
  var bubbleRadius = packed.radius * cell;
  var depth = hitDistance - packed.height * cell * select(1.5, 1.0, isCluster);
  var isCovered = packed.height > 0.0;

  // Among them sit a few clear bubbles, up to three times as wide and half buried. Small ones are the most common.
  for (var i = 0u; isCluster && i < DOTS; i++) {
    let random = hash3(i32(in.seed & 0xffffffu), i32(i), 7);
    let size = hash1(random);
    // Most gaps hold tiny bubbles. Occasionally one spans two cells.
    let cubic = size * size * size;
    let dotRadius =
      select(
        min((0.9 + 1.7 * cubic) * cell, 0.8 * radius),
        min((0.38 + 0.98 * cubic * cubic * cubic) * cell, 2.1 * radius),
        COVE,
      );
    let angle = 6.2832 * hash1(random + 1u);
    let away = (CLUSTER_REACH * radius - dotRadius) * sqrt(hash1(random + 2u)) * 0.9;
    let centre = middle + (axisX * cos(angle) + axisY * sin(angle)) * away + in.up * 0.15 * dotRadius;
    let along = dot(centre, rayDir);
    let halfChordSquared = dotRadius * dotRadius - ray_offset_squared(centre, rayDir, along);
    let dotDistance = along - sqrt(max(halfChordSquared, 0.0));
    if (halfChordSquared > 0.0 && (!isCovered || dotDistance < depth)) {
      normal = (rayDir * dotDistance - centre) / dotRadius;
      bubbleRadius = dotRadius;
      depth = dotDistance;
      isCovered = true;
    }
  }

  // Hidden behind a wave? The water is not quite flat, and at a low angle a ripple of a millimetre already shifts the
  // point where the ray meets it by a lot.
  if (!isCovered || hitDistance > surfaceDistance + 2.0 * in.fine / max(facing, 0.12)) {
    discard;
  }
  if (collar) {
    // Carry local coverage in the normal length without another render target.
    let weight = 1.0 - smooth_ramp(0.82, COLLAR_REACH, length(offset) / radius);
    normal *= 1.0 + weight;
    depth -= 0.60 * radius * weight;
  }
  return Out(vec4f(normal, -bubbleRadius / (hitDistance * view.pixelSize)), depth / 60.0);
}
