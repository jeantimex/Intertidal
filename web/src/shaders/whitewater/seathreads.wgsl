/*
 * Threads of old foam on the open sea in front of a block: an irregular net that winds, branches and breaks off.
 *
 * Shared by shade.wgsl, which paints it where there are no particles, and emit.wgsl, which lets the same net in at the edge of the
 * simulation, so that threads go on across that edge. Needs `params` and the noise of common.wgsl.
 */

/// Where a point lies among scattered cells (Worley 1996), in units of the size of a cell. x: distance from the border between
/// the two nearest cells, y: from the junction where a third one meets them. Both are 0 there.
fn border_gap(p: vec2f, seed: i32) -> vec2f {
  let square = vec2i(floor(p));
  var nearest = vec3f(9.0);
  for (var i = 0; i < 9; i++) {
    let corner = square + vec2i(i % 3, i / 3) - 1;
    let hash = hash3(corner.x, corner.y, seed);
    let sway = 0.5 + 0.45 * sin(vec2f(hash1(hash), hash1(hash + 1u)) * 6.2832 + params.time * 0.35);
    let gap = distance(p, vec2f(corner) + sway);
    if (gap < nearest.x) {
      nearest = vec3f(gap, nearest.xy);
    } else if (gap < nearest.y) {
      nearest = vec3f(nearest.x, gap, nearest.y);
    } else {
      nearest.z = min(nearest.z, gap);
    }
  }
  return nearest.yz - nearest.x;
}

/// How much foam there is at a point of the open sea, 0 to 1. Low values are loose specks beside the threads.
fn sea_threads(position: vec2f) -> f32 {
  let p = vec3f(position - vec2f(0, 0.05) * params.time, 0.04 * params.time);

  // Three rounds of bending, each finer than the last: wide bows, then bends, then the small kinks of torn foam.
  let q = p + 0.070 * vec3f(noise(p * 6.0), noise(p * 6.0 + 40.0), 0.0);
  let r = q + 0.026 * vec3f(noise(q * 21.0 + 9.0), noise(q * 21.0 + 70.0), 0.0);
  let s = r + 0.009 * vec3f(noise(r * 63.0 + 3.0), noise(r * 63.0 + 90.0), 0.0);

  // Some areas are full of foam and others almost bare. Along a thread the width changes, but it seldom breaks off.
  let plenty = smooth_ramp(-0.40, 0.45, noise(p * 2.7 + 20.0) + 0.5 * noise(p * 6.0));
  let swell = noise(q * 13.0 + 5.0) + 0.6 * noise(r * 37.0);
  let net = border_gap(s.xy * 5.5, 11);
  let mesh = border_gap(s.yx * 12.0, 23);

  // Foam gathers in clumps where threads meet.
  let clump = 0.10 * smooth_ramp(0.28, 0.0, net.y);
  let wide = max(0.034 + 0.050 * swell + clump, 0.008) * plenty;
  let fine = max(0.012 + 0.075 * noise(q * 17.0 + 50.0), 0.0) * plenty;
  let threads =
    max(smooth_ramp(1.3 * wide + 0.001, 0.2 * wide, net.x), 0.7 * smooth_ramp(1.3 * fine + 0.001, 0.2 * fine, mesh.x));
  let specks = 0.42 * plenty * exp(-net.x / (0.05 + 0.6 * wide));
  return max(threads, specks);
}
