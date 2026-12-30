/*
 * The bubbles that one can tell apart in the foam of the basin: how large they are. Shared by the kernels that pack them
 * (claim.wgsl, packing.wgsl) and the pass that draws them (pits.wgsl). Needs records.wgsl and `params`.
 *
 * Foam is a thick white layer of bubbles too fine to see. Set into it are clear ones. Every foam particle can carry one, but
 * most have no room for it.
 */

/// Cells of the map of bubbles along one cell of the foam map.
const PIT_SPOTS = 3u;
/// Radius of the largest bubble and of the smallest that is drawn, in metres.
const LARGEST_PIT = 0.0085;
const SMALLEST_PIT = 1.0e-3;
/// Sets how many bubbles of any size there are: the radius that every one of them would reach in one closed layer of foam.
const COMMON_PIT = 0.74e-3;
/// How deep they sit: height of the rim above the middle of the sphere, in radii.
const PIT_SINK = 0.80;

/// Present radius. It is kept in the bits that hold `rest` in the sea, finer for small bubbles.
fn pit_radius(bits: u32) -> f32 {
  let root = whitewater_rest(bits);
  return LARGEST_PIT * root * root;
}

/// The bits that stand for a radius. `random` from 0 to 1 rounds fairly.
fn pit_root(radius: f32, random: f32) -> f32 {
  return clamp(sqrt(radius / LARGEST_PIT) + random / 63.0, 0.0, 1.0);
}

/// Who gives way to whom: the larger number stays. It belongs to the particle, so it never changes.
fn pit_rank(id: u32) -> f32 {
  return 1.0 - hash1(id ^ 0x7c15u);
}

/// Radius up to which a bubble would like to grow. Twice as wide means 24 times as rare, as on photos of river foam. In thick
/// foam there are more particles in the same area, and therefore each wants less.
fn pit_wish(id: u32, layers: f32) -> f32 {
  let crowd = max(layers, 0.15) * f32(params.maxWhitewater) / 1.4e6;
  return min(COMMON_PIT * pow(max(1.0 - pit_rank(id), 1e-6) * crowd, -1.0 / 4.6), LARGEST_PIT);
}
