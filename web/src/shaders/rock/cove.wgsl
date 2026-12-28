// The same signed distance field drives collisions, refraction and the visible rock.
fn terrain_height(p: vec2f) -> f32 {
  // Jittered, round cobbles. Only the ground pass pays for the nine neighbours.
  let grid = p * vec2f(31.0, 35.0);
  let cell = vec2i(floor(grid));
  var stones = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let id = cell + vec2i(x, y);
      let key = hash3(id.x, id.y, 31);
      let offset = vec2f(hash1(key), hash1(key ^ 71u));
      let d = grid - vec2f(id) - offset;
      stones = max(stones, 0.45 + 0.65 * hash1(key ^ 121u) - dot(d, d));
    }
  }
  return 0.098 + 0.028 * noise(vec3f(p * 5.0, 0.0)) + 0.029 * stones;
}

fn rock_field(p: vec3f, groundDistance: f32) -> f32 {
  // A tilted prism, with a broad sun-facing facet and a chipped corner.
  let q = p - vec3f(1.30, 1.01, 0.34);
  let face = dot(q, vec3f(-0.53, -0.84, 0.25));
  let side = dot(q, vec3f(0.79, -0.58, 0.012));
  let left = dot(q, vec3f(-0.86, -0.49, 0.28)) - 0.162;
  let cap = dot(q, vec3f(-0.48, -0.38, 0.79)) - 0.275;
  let bevel = dot(q, vec3f(0.71, -0.69, 0.10)) - 0.028;
  let block = max(max(face, side), max(left, max(cap, bevel)));
  let wall = 1.385 - p.y + 0.058 * noise(vec3f(p.xy * 4.0, 1.2)) + 0.08 * (p.z - 0.34);
  let spur = max(1.345 - p.y - 0.23 * (p.x - 0.75) + 0.21 * (p.z - 0.34), p.x - 0.86 + 0.45 * (p.z - 0.34));
  let back = min(wall, spur);
  let bank = max(1.22 - p.y, p.x - 0.61);
  let edge = max(1.29 - p.x, 1.06 - p.y + 0.11 * (p.z - 0.34) + 0.33 * (p.x - 1.34));
  let cliff = min(min(block, back), min(bank, edge));
  if (groundDistance < cliff) {
    return groundDistance;
  }
  if (abs(cliff) > 0.075) {
    return cliff - sign(cliff) * 0.038;
  }
  let joint = abs(dot(q, vec3f(-0.48, 0.16, 0.86)) - 0.11 + 0.004 * noise(p * 25.0));
  let groove = 0.018 * (1.0 - smoothstep(0.0, 0.023, joint)) * smoothstep(-0.145, -0.09, q.x);
  return cliff + groove - 0.018 * fbm(p * 7.0, 3) - 0.006 * (ridged(p * vec3f(27, 24, 31), 3) - 0.3);
}
