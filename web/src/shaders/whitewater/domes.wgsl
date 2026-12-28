/*
 * Draws the bubbles of the foam, close up.
 *
 * Every foam particle is either a small patch of fine bubbles or one larger bubble with a collar of fine ones
 * (domesize.wgsl). Patches overlap, and the depth buffer keeps the nearest bubble at each pixel, so foam looks like what
 * it is: bubbles pressed together, each cutting into its neighbours. The water in front hides what is below the waterline.
 *
 * The fine bubbles are only 0.2 mm in radius. They blur into an even white, in which wider, clear ones stand out. Where
 * the foam ends is not decided here but by the soft film of foam in shade.wgsl.
 *
 * A large bubble needs other foam around it. On its own it is drawn as a patch too, and it grows as foam gathers, so
 * no big clear balls drift about on open water. It needs quiet water as well: a crash breaks it up.
 *
 * When:   while rendering, after the water and foam passes and before shading.
 * Input:  whitewater through domeList (compact.wgsl), foamLayers, depthTexture. `view` and its helpers come from
 *         view.wgsl.
 * Output: one texture for shade.wgsl. xyz: normal of the bubble. w: its radius in pixels, negative for a fine one, and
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

/// Distance from the middle of a cluster to its edge, in radii of a bubble of average size.
const CLUSTER_REACH = 3.9;

/// Distance from the middle of a large bubble to the edge of the collar of finer ones around it, in its radii.
const COLLAR_REACH = 1.9;

/// Side of the square that each fine bubble of a patch has to itself, in metres. Their radius is about 0.2 mm. That is
/// too small to see them one by one from a step away, and it is what makes foam look like foam and not like beads.
const BEAD_CELL = 0.30e-3;

/// Clear bubbles of middling size in each patch.
const DOTS = 3u;

/// What the vertex shader hands to the fragment shader.
struct VertexOut {
  @builtin(position) position: vec4f, // clip space; in the fragment shader the pixel position
  @location(0) @interpolate(flat) sphere: vec4f, // centre seen from the eye, and radius of a bubble in w; metres
  @location(1) @interpolate(flat) up: vec3f, // normal of the water below
  @location(2) @interpolate(flat) turn: vec2f, // cosine and sine by which the fine bubbles are turned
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

/// One corner of the square that covers a bubble or cluster. It also seats them on the drawn surface.
@vertex
fn vs(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> VertexOut {
  // Start outside the picture. Returning early then draws nothing.
  var out: VertexOut;
  out.position = vec4f(2, 2, 2, 1);

  let particle = whitewater[domeList[instance]];
  let id = whitewater_id(particle.bits);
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
  let fine = fine_radius() * (0.75 + 0.45 * hash1(id ^ 0x2c1bu)) * clamp(0.4 + 1.5 * particle.life, 0.0, 1.0);
  var single = dome_radius(particle.bits, particle.life) * company;
  if (COVE) {
    // A few millimetre-scale bubbles among many smaller ones. The radius stays
    // attached to a particle as it moves, tapering as it drains or loses contact.
    let pick = hash1(id ^ 0x3cd7u);
    let u = max(0.0, (pick - 0.77) / 0.23);
    let bead = 0.00228 * params.bubbleSize * u * u * u * u * u * smooth_ramp(0.0, 0.55, particle.life);
    let support = smooth_ramp(0.05, 0.37, layers) * mix(1.0, 0.52, smooth_ramp(0.48, 1.27, layers));
    single = max(single, bead) * support;
  }
  let isCluster = single < 1.0 * fine;
  var radius = select(single, fine, isCluster);

  // Seat it on the surface that is drawn, which the particle itself only follows to within a cell or so.
  let rayDir = pixel_ray(projected.xy);
  let surfaceDistance = textureLoad(depthTexture, vec2i(projected.xy), 0).r;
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

  // Slope of the water around it: two surface points next to the bubble, to the right and below on the screen.
  let probe = vec2f(max(radiusPixels * reach, 2.0), 0);
  let lastPixel = vec2f(view.resolution) - 1.0;
  let pixelRight = clamp(projected.xy + probe.xy, vec2f(0), lastPixel);
  let pixelBelow = clamp(projected.xy + probe.yx, vec2f(0), lastPixel);
  let edgeRight = pixel_ray(pixelRight) * textureLoad(depthTexture, vec2i(pixelRight), 0).r - rayDir * surfaceDistance;
  let edgeBelow = pixel_ray(pixelBelow) * textureLoad(depthTexture, vec2i(pixelBelow), 0).r - rayDir * surfaceDistance;

  // Their cross product is the normal, turned towards the eye. If one of the points lies on another surface further
  // back, the slope would be nonsense, and straight up is used instead.
  var up = vec3f(0, 0, 1);
  if (max(length(edgeRight), length(edgeBelow)) < 6.0 * radius * reach) {
    let normal = cross(edgeRight, edgeBelow);
    up = normalize(normal * -sign(dot(normal, rayDir)) + 1e-12);
  }

  // Sink it into the water, along that slope. Large bubbles float as flat domes, fine ones are nearly whole balls.
  let centre = surfacePoint - up * (select(dome_sink(), 0.22, isCluster) * radius);
  let projectedCentre = project_point(centre);

  let uv = vec2f(f32(vertex & 1u), f32(vertex >> 1u)) * 2.0 - 1.0;
  let angle = 6.2832 * hash1(id ^ 0x77a1u);
  out.sphere = vec4f(centre - view.eye, radius);
  out.up = up;
  out.seed = id;
  out.fine = select(fine, radius, isCluster);
  out.turn = vec2f(cos(angle), sin(angle));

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
  height: f32, // above the plane; 0 where there is none
  radius: f32, // of the bubble
  slope: vec2f, // sideways part of its normal
}

/// Packed bubbles around the origin. One fine bubble per square of a grid, out of place at random, all of nearly one
/// size. Its square height above the plane is r² - d², and the highest wins, which presses neighbours together along
/// straight walls, as in real foam. Only bubbles whose middle lies between `inner` and `outer` count.
fn packed_bubbles(point: vec2f, inner: f32, outer: f32, seed: u32) -> Packed {
  var best = Packed(0.0, 1.0, vec2f(0));
  let square = vec2i(floor(point));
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
    let radius = 0.62 + 0.42 * size * size;
    let away = point - centre;
    let height = radius * radius - dot(away, away);
    if (height > best.height) {
      best = Packed(height, radius, away / radius);
    }
  }
  best.height = sqrt(best.height);
  return best;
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
    // `along` is the distance on the ray to the point nearest the centre. By Pythagoras, `halfChordSquared` is how far
    // the surface is from there, squared. Below zero the ray misses.
    let along = dot(in.sphere.xyz, rayDir);
    let halfChordSquared = radius * radius - ray_offset_squared(in.sphere.xyz, rayDir, along);
    let hitDistance = along - sqrt(max(halfChordSquared, 0.0));

    // Only the part above the water shows. Ripples would let the underside through here and there, and then it would look
    // like a ball lying on the water, so the plane of the water cuts it off as well.
    let isAbove = dot(rayDir * hitDistance - middle, in.up) > 0.0;

    // It shoulders the fine ones in front of it aside: it counts as nearer than it is. Depth is scaled to 60 m.
    if (halfChordSquared > 0.0 && isAbove && hitDistance <= surfaceDistance + 0.5 * radius) {
      return
        Out(
          vec4f((rayDir * hitDistance - in.sphere.xyz) / radius, radius / (hitDistance * view.pixelSize)),
          (hitDistance - 1.2 * radius) / 60.0,
        );
    }
  }

  // Two directions along the water, turned at random.
  let side = normalize(cross(in.up, view.forward) + 1e-6);
  let ahead = cross(side, in.up);
  let axisX = side * in.turn.x + ahead * in.turn.y;
  let axisY = ahead * in.turn.x - side * in.turn.y;

  // Where the ray meets the plane of the water.
  let facing = max(-dot(rayDir, in.up), 0.05);
  let hitDistance = -dot(middle, in.up) / facing;
  let offset = rayDir * hitDistance - middle;
  let cell = BEAD_CELL * params.bubbleSize * select(1.0, 1.66, COVE);
  let point = vec2f(dot(offset, axisX), dot(offset, axisY)) / cell;

  // A cluster is a round patch. A large bubble wears a collar: the fine bubbles touch the circle where the cap meets the film.
  let packed =
    packed_bubbles(
      point,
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
    let dotRadius = min((0.9 + 1.7 * size * size * size) * cell, 0.8 * radius);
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
  return Out(vec4f(normal, -bubbleRadius / (hitDistance * view.pixelSize)), depth / 60.0);
}
