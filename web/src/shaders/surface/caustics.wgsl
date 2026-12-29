// Each row of the surface grid is a triangle strip. Refracting its vertices
// compresses and folds triangles. Additive blending sums overlapping paths.
@group(0) @binding(0) var lightField: texture_2d<f32>;

override COLS: f32;
override ROWS: f32;
override SCALE: f32;

struct Beam {
  @builtin(position) clip: vec4f,
  @location(0) source: vec2f,
  @location(1) flux: f32,
}

// Pair short waves with slightly oblique returns from the rock faces.
// Their interference lets individual folds swell and collapse in place,
// while the sampled surface carries the direction of the incoming surge.
fn fine_slope(p: vec2f, t: f32) -> vec2f {
  let waves = array(vec2f(54, 19), vec2f(-21, 67), vec2f(-34, 28), vec2f(33, 52), vec2f(-13, -48), vec2f(77, -16));
  var slope = vec2f(0);
  for (var i = 0; i < 6; i++) {
    let k = waves[i];
    let phase = sqrt(9.81 * length(k)) * t;
    let dir = normalize(k);
    let across = vec2f(-dir.y, dir.x);
    let angle = 0.23 * sin(2.4 * f32(i) + 1.0);
    let back = across * sin(angle) - dir * cos(angle);
    let incoming = cos(dot(k, p) - phase);
    let returning = cos(length(k) * dot(back, p) - phase + f32(i) * 2.7);
    slope += dir * incoming + 0.88 * back * returning;
  }
  return slope * 0.116;
}

@vertex
fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) row: u32) -> Beam {
  let uv = vec2f(f32(i / 2u), f32(row + i % 2u)) / vec2f(COLS, ROWS);
  let field = textureSampleLevel(lightField, linearSampler, uv, 0.0);
  let p = vec3f(uv * DOMAIN.xy, field.w);
  let slope =
    fine_slope(p.xy, view.time * 0.46) * min(view.rippleStrength * 4.0, 1.4) * smoothstep(0.34, 0.93, field.z);
  let n = normalize(mix(vec3f(0, 0, 1), field.xyz, 0.48) - vec3f(slope, 0));
  let flux = smoothstep(0.15, 0.65, field.z) * smoothstep(0.0, 0.45, dot(n, view.sunDirection));
  let ray = refract(-view.sunDirection, n, 0.75);
  let targetUV = bed_uv(p, ray);
  return Beam(vec4f(targetUV * vec2f(2, -2) + vec2f(-1, 1), 0, 1), uv * vec2f(COLS, ROWS) * SCALE, flux);
}

@fragment
fn main(b: Beam) -> @location(0) f32 {
  // Source area per receiver pixel, normalised to one on a flat surface.
  let x = dpdx(b.source);
  let y = dpdy(b.source);
  let area = abs(x.x * y.y - x.y * y.x);
  return min(area, 14.0) * smoothstep(0.7, 1.0, b.flux);
}
