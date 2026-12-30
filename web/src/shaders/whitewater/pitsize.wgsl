/*
 * The bubbles that one can tell apart in the foam: how large they are. Shared by the kernels that pack them
 * (claim.wgsl, packing.wgsl) and the pass that draws them (pits.wgsl). Needs records.wgsl and `params`.
 *
 * Foam is a thick white layer of bubbles too fine to see. Set into it are clear ones. Every foam particle can carry one, but
 * most have no room for it.
 */

const PIT_INDEX_BITS = 22u; // Up to 4,194,304 whitewater particles.
const PIT_INDEX_MASK = (1u << PIT_INDEX_BITS) - 1u;
/// Cells of the map of bubbles along one cell of the foam map.
const PIT_SPOTS = 3u;
/// Radius of the largest bubble and of the smallest that is drawn, in metres.
const LARGEST_PIT = 0.0085;
const SMALLEST_PIT = 1.0e-3;

/// Present radius. The square root encoding keeps finer steps for small bubbles.
fn pit_radius(bits: u32) -> f32 {
  let root = cap_root(bits);
  return LARGEST_PIT * root * root;
}

/// The bits that stand for a radius. `random` from 0 to 1 rounds fairly.
fn pit_root(radius: f32, random: f32) -> f32 {
  return clamp(sqrt(radius / LARGEST_PIT) + random / 63.0, 0.0, 1.0);
}
