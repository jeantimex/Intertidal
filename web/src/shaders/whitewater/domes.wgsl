/*
 * Draws the bubbles of the foam as real spheres resting on the water.
 *
 * Every foam particle is either a cluster of three to seven fine bubbles or one larger bubble (domesize.wgsl).
 * Clusters overlap, and the depth buffer keeps the nearest sphere at each pixel, so foam looks like what it is: bubbles pressed together,
 * each cutting into its neighbours. The water in front hides what is below the waterline.
 *
 * A large bubble needs other foam around it. On its own it is drawn as a cluster too, and it grows as foam gathers, so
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

/// Bubbles of a cluster: centre and radius, in units of the radius of a fine bubble. One in the middle, six around it,
/// all a little out of place, because a perfect hexagon would show. Listed so that the first few are neighbours.
const CLUSTER =
  array<vec3f, 7>(
    vec3f(0.10, -0.08, 1.12),
    vec3f(1.72, 0.22, 0.84),
    vec3f(0.72, 1.66, 1.16),
    vec3f(-0.98, 1.36, 0.74),
    vec3f(-1.82, -0.16, 1.08),
    vec3f(-0.70, -1.62, 0.80),
    vec3f(1.04, -1.50, 1.20),
  );
/// Distance from the middle of a cluster to its edge, in the same units.
const CLUSTER_REACH = 2.95;

/// What the vertex shader hands to the fragment shader.
struct VertexOut {
  @builtin(position) position: vec4f, // clip space; in the fragment shader the pixel position
  @location(0) @interpolate(flat) sphere: vec4f, // centre seen from the eye, and radius of a bubble in w; metres
  @location(1) @interpolate(flat) up: vec3f, // normal of the water below
  @location(2) @interpolate(flat) turn: vec2f, // cosine and sine by which a cluster is turned; 0 for a single bubble
  @location(3) @interpolate(flat) count: u32, // number of bubbles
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
  let layers = foamLayers[mapCell.y * params.foamMapSize.x + mapCell.x];
  let company = smooth_ramp(0.25, 0.70, layers);

  // Bubbles on their own drain and shrink, so that no sharp little groups are strewn over open water.
  // A large bubble grows with its company. While it is small it is a cluster like the others.
  let fine =
    fine_radius()
      * (0.75 + 0.45 * hash1(id ^ 0x2c1bu))
      * clamp(0.4 + 1.5 * particle.life, 0.0, 1.0)
      * mix(0.2, 1.0, smooth_ramp(0.04, 0.20, layers));
  let single = dome_radius(particle.bits, particle.life) * company;
  let isCluster = single < 1.3 * fine;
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
  let reach = select(1.0, CLUSTER_REACH, isCluster);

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
  let centre = surfacePoint - up * (select(0.50, 0.22, isCluster) * radius);
  let projectedCentre = project_point(centre);

  let uv = vec2f(f32(vertex & 1u), f32(vertex >> 1u)) * 2.0 - 1.0;
  let angle = 6.2832 * hash1(id ^ 0x77a1u);
  out.sphere = vec4f(centre - view.eye, radius);
  out.up = up;
  out.count = select(1u, 3u + u32(5.0 * hash1(id ^ 0x19c3u)), isCluster);
  out.turn = select(vec2f(0), vec2f(cos(angle), sin(angle)), isCluster);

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

/// Exact intersection of the pixel's ray with the sphere, or with the nearest of a cluster.
@fragment
fn fs(in: VertexOut) -> Out {
  let rayDir = pixel_ray(in.position.xy);
  let isCluster = any(in.turn != vec2f(0));

  // Two directions along the water, turned at random for each cluster.
  let side = normalize(cross(in.up, view.forward) + 1e-6);
  let ahead = cross(side, in.up);
  let axisX = (side * in.turn.x + ahead * in.turn.y) * in.sphere.w;
  let axisY = (ahead * in.turn.x - side * in.turn.y) * in.sphere.w;

  var hitDistance = 1e9;
  var hitCentre = in.sphere.xyz;
  var hitRadius = in.sphere.w;
  for (var i = 0u; i < in.count; i++) {
    var centre = in.sphere.xyz;
    var radius = in.sphere.w;
    if (isCluster) {
      let bubble = CLUSTER[i];
      centre += axisX * bubble.x + axisY * bubble.y;
      radius *= bubble.z;
    }

    // `along` is the distance on the ray to the point nearest the centre. By Pythagoras, `halfChordSquared` is how far
    // the surface is from there, squared. Below zero the ray misses.
    let along = dot(centre, rayDir);
    let halfChordSquared = radius * radius - (dot(centre, centre) - along * along);
    let distance = along - sqrt(max(halfChordSquared, 0.0));
    if (halfChordSquared > 0.0 && distance < hitDistance) {
      hitDistance = distance;
      hitCentre = centre;
      hitRadius = radius;
    }
  }

  // Missed, hidden below the waterline, or behind a wave or rock.
  if (hitDistance > textureLoad(depthTexture, vec2i(in.position.xy), 0).r) {
    discard;
  }

  // A large bubble shoulders the fine ones in front of it aside: it counts as nearer than it is. Depth is scaled to 60 m.
  let depth = hitDistance - select(1.2 * hitRadius, 0.0, isCluster);
  return
    Out(
      vec4f(
        (rayDir * hitDistance - hitCentre) / hitRadius,
        hitRadius / (hitDistance * view.pixelSize) * select(1.0, -1.0, isCluster),
      ),
      depth / 60.0,
    );
}
