/*
 * The pattern of old foam on calm water: a net of threads around open, roundish holes. Such a net is what remains when a
 * film of foam tears.
 *
 * Shared by emit.wgsl, which lays foam down along the threads, and cohere.wgsl, which keeps the holes open. Both have to
 * see the same net. Needs `params` and the noise of common.wgsl.
 */

/// How far a point is from the nearest thread: 0 on it, up to about 1 in the middle of a hole. One unit is about 10 cm.
/// Some holes stay closed. Inside those the value falls below 0 instead, so that foam is thickest in their middle.
///
/// One point is scattered per square of 10 cm. Threads run where the two nearest points are equally far away (Worley
/// 1996).
fn thread_gap(position: vec2f) -> f32 {
  let p = vec3f(position, params.time * 0.02);
  let bent = position * 10.0 + vec2f(noise(p * 14.0 + 5.0), noise(p * 14.0 + 9.0)) * 0.55;
  let square = vec2i(floor(bent));
  var closed = 0.0;
  var nearest = 9.0;
  var second = 9.0;
  for (var i = 0; i < 9; i++) {
    let corner = square + vec2i(i % 3, i / 3) - 1;
    let seed = hash3(corner.x, corner.y, 71);

    // The points wander, so that holes open and close over time.
    let sway = 0.5 + 0.45 * sin(vec2f(hash1(seed), hash1(seed + 1u)) * 6.2832 + params.time * 0.12);
    let gap = distance(bent, vec2f(corner) + sway);
    second = min(second, max(nearest, gap));
    if (gap < nearest) {
      nearest = gap;

      // About one in five is closed at any time. Each opens and closes over a minute or two.
      closed = smooth_ramp(0.60, 0.90, sin(hash1(seed + 2u) * 6.2832 + params.time * 0.07));
    }
  }
  return (second - nearest) * mix(1.0, -0.85, closed);
}
