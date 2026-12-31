/*
 * What stands behind the miniature: a wooden table, and the room around it, out of focus.
 *
 * Only for rock.wgsl, whose picture is kept and refined, so that the grain of the wood comes out smooth. Needs stage.wgsl and
 * rockfield.wgsl. Lengths are in metres of the miniature, about five times those of the room. Numbers were tuned by eye.
 */

/// Colour of the wood, and its relief and roughness: x roughness, y slope across the grain, z slope along it, both around 0.5.
@group(0) @binding(5) var woodTexture: texture_2d<f32>;
@group(0) @binding(6) var woodDetailTexture: texture_2d<f32>;

/// Length of table that one copy of the picture covers.
const WOOD_SIZE = 5.6;

/// Sunlight that gets past the block to a point on the table. The sea lets some through, tinted blue.
fn light_past_block(p: vec3f) -> vec3f {
  let inverse = safe_inverse(view.sunDirection);
  let sea = ray_box(p, inverse, vec3f(BLOCK_LEFT, BLOCK_FRONT, 0), vec3f(WATER_RIGHT, BLOCK_BACK, SEA_TOP));
  let through = max(sea.y - max(sea.x, 0.0), 0.0);
  let tint = mix(vec3f(1), vec3f(0.42, 0.52, 0.72) * exp(-view.absorb * through), smooth_ramp(0.0, 0.05, through));

  // As in `rock_shadow`, but from far outside the baked volume. Its edges are left out: beyond them there is nothing.
  let range = ray_box(p, inverse, ROCK_ORIGIN + 0.006, ROCK_ORIGIN + ROCK_SIZE - 0.006);
  var t = max(range.x, 0.008);
  var light = 1.0;
  for (var i = 0; i < 56 && t < range.y; i++) {
    let gap = rock_distance(p + view.sunDirection * t);
    light = min(light, gap * 20.0 / max(t, 0.05));
    if (light < 0.01) {
      return vec3f(0);
    }
    t += clamp(gap * 0.8, 0.006, 0.12);
  }
  return tint * clamp(light, 0.0, 1.0) * box_shadow(p, BUILDINGS_MIN - 0.02, BUILDINGS_MAX + 0.02);
}

/// Where the ray through a pixel meets the top of the table, in units of the picture of the wood.
fn wood_place(pixel: vec2f) -> vec2f {
  let ray = pixel_ray(pixel);
  let place = view.eye.xy - ray.xy * (view.eye.z / min(ray.z, -1e-3));
  // The grain runs along the table.
  return place.yx / WOOD_SIZE;
}

/// What a ray sees that misses the miniature. Alpha: how much light it scatters back. `pixel` is where it starts on the screen.
fn stage_backdrop(direction: vec3f, pixel: vec2f) -> vec4f {
  let distance = table_hit(view.eye, direction);
  if (distance > 1e3) {
    // The lens is focused on the miniature.
    var blurred = vec3f(0);
    for (var i = 0; i < 24; i++) {
      // Points of a disc, spread evenly by the golden angle.
      let turn = 2.39996 * f32(i);
      let offset = 0.030 * sqrt((f32(i) + 0.5) / 24.0) * vec2f(cos(turn), sin(turn));
      blurred += room_light(normalize(direction + view.right * offset.x + view.up * offset.y), 0.14);
    }
    return vec4f(blurred / 24.0, 0.0);
  }
  let p = view.eye + direction * distance;
  let onTop = p.z > -0.0005;

  // On the rim the grain goes on around the corner.
  var place = vec2f(p.y + p.z, p.x) / WOOD_SIZE;
  var across = vec2f(0.0008);
  var down = vec2f(0.0008);
  if (onTop) {
    place = wood_place(pixel);
    across = wood_place(pixel + vec2f(1, 0)) - place;
    down = wood_place(pixel + vec2f(0, 1)) - place;
  }
  let detail = textureSampleGrad(woodDetailTexture, roomSampler, place, across, down).xyz;
  // A darker stain than in the picture, so that the miniature stands out.
  let albedo = textureSampleGrad(woodTexture, roomSampler, place, across, down).rgb * vec3f(0.42, 0.355, 0.32);

  let fromMiddle = p.xy - TABLE_CENTER;
  let side = normalize(max(abs(fromMiddle) - TABLE_HALF + TABLE_CORNER, vec2f(0)) * sign(fromMiddle) + 1e-6);
  // The edge is rounded a little and catches the light.
  let bevel = smooth_ramp(-0.035, 0.0, table_edge(p.xy));
  var normal = normalize(vec3f(side * bevel * 0.8, 1.0));
  if (!onTop) {
    normal = normalize(vec3f(side, 0.9 * smooth_ramp(-0.05, 0.0, p.z)));
  }
  normal = normalize(normal + 0.2 * vec3f(detail.zy - 0.5, 0.0));

  // Close to the block, the table sees less of the room.
  let beside = max(vec2f(BLOCK_LEFT, BLOCK_FRONT) - p.xy, max(p.xy - vec2f(WATER_RIGHT, BLOCK_BACK), vec2f(0)));
  let gap = length(max(beside, vec2f(0)));
  let open = 1.0 - 0.50 * exp(-gap / 0.10) - 0.28 * exp(-gap / 0.50);

  let roughness = 0.40 + 0.16 * (detail.x - 0.53);
  let color = lit_surface(normal, -direction, albedo, roughness, 0.0, light_past_block(p + normal * 0.002), open);
  return vec4f(color, 0.52 * dot(albedo, vec3f(0.3, 0.6, 0.1)) * open);
}
