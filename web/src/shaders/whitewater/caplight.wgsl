/// A clear cap from pits.wgsl, lit by the local film and the scene environment.
fn clear_bubble(
  bubble: vec4f,
  up: vec3f,
  ray: vec3f,
  water: vec3f,
  white: vec3f,
  pixels: f32,
  transmitted: vec3f,
  fine: vec3f,
) -> vec3f {
  let n = bubble.xyz;
  let radius = bubble.w;
  let sink = cap_sink(radius);
  // 0 in the middle, 1 at the rim.
  let level = n - up * dot(n, up);
  let cap = sqrt(1.0 - sink * sink);
  let away = clamp(length(level) / cap, 0.0, 1.0);

  // The water below lies in the shade of the foam, and its curved surface no longer mirrors the window as a whole.
  let calm = (water * 0.20 + white * 0.072) / (0.30 + dot(water, vec3f(0.3, 0.6, 0.1)));
  // Small caps transmit the local water colour through the thin film.
  let open = smooth_ramp(0.0010, 0.0045, radius);
  let base = mix(white * 0.36, calm, 0.9 * open);
  let floor = mix(transmitted, base, smoothstep(0.0010, 0.0026, radius));
  // The top of a submerged sphere is either its silhouette or the cut
  // by the foam plane. Find that boundary at this pixel's horizontal offset.
  let vertical = normalize(view.up - dot(view.up, ray) * ray);
  let horizontal = cross(ray, vertical);
  let x = dot(n, horizontal);
  let y = dot(n, vertical);
  let tilt = max(-dot(up, ray), 0.0);
  let height = dot(up, vertical);
  let norm = max(tilt * tilt + height * height, 1e-5);
  let plane = sink - x * dot(up, horizontal);
  let silhouette = sqrt(max(0.0, 1.0 - x * x));
  let cut = (plane * height + tilt * sqrt(max(0.0, norm * (1.0 - x * x) - plane * plane))) / norm;
  let upper = select(cut, silhouette, height * silhouette > plane);
  let large = smoothstep(0.0013, 0.0032, radius);
  let wall = mix(0.34 * smoothstep(0.2, 0.95, away), 0.08 * away, large);
  var color = mix(floor, white, wall);

  // The film reflects the environment, on both of its sides.
  let facing = clamp(-dot(n, ray), 0.0, 1.0);
  let mirror = min(1.2 * schlick(facing, 0.03), 0.12) * smooth_ramp(0.002, 0.006, radius);
  let room = min(sky_color(reflect(ray, n)), vec3f(1.5));
  color = mix(color, room, mirror);

  // Leave a thin, translucent seam at the foot of the cap.
  let lip = smoothstep(mix(0.40, 0.74, large), 0.94, away);
  let wallLight = mix(max(white, floor) * 1.32, fine, large);
  color = mix(color, wallLight, lip * mix(1.0, 0.24, large));

  // A bright core with a softer shoulder, tapering towards the sides.
  let taper = smoothstep(0.0, 0.85, 1.0 - pow(abs(x - sink * dot(up, horizontal)) / cap, 2.0));
  let width = max(0.75, pixels * mix(0.035, 0.11, taper));
  let depth = max(upper - y, 0.0) * pixels / cap;
  let band = (depth - 0.68 * width) / width;
  let arc = 0.78 * exp(-1.65 * band * band) + 0.22 * exp(-0.24 * band * band);
  color += (fine * 1.88 + room * 0.42) * arc * taper * large;
  // Soften the rim and fade subpixel bubbles.
  let edge = smooth_ramp(0.0, max(1.0, 0.13 * pixels), (1.0 - away) * pixels + 0.4);
  return mix(white, color, edge * min(pixels, 1.0));
}
