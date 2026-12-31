/*
 * Bakes the rock into a 3D texture of signed distances: positive in open air or water, negative inside rock, in
 * metres.
 *
 * When it runs: once at start-up, and again if the quality level asks for another voxel size. It is not part of a
 * frame.
 *
 * Why bake at all: the rock formula in terrain.wgsl adds up many octaves of noise. That is far too slow to evaluate
 * at every step of every ray, while a texture lookup is cheap. The renderer and the water solver both read this one
 * volume, so what is drawn and what the water bumps into always agree.
 *
 * The volume is made in three stages:
 *   1. `ground` samples the terrain once per column, then `rock` evaluates the relief at every voxel.
 *   2. `settle` (here) removes pieces that would float in the air.
 *   3. clearance.wgsl limits the values to honest distances, so that rays can trust them as step lengths.
 *
 * The work is cut into slabs of 8 horizontal slices, one submission each, so that no single one keeps the GPU busy
 * for long. A slab goes into plain buffers first and is copied into the texture from there (see render/rock.ts).
 */

/// Rock distance at every voxel of this slab, x fastest, then y, then z. Written by `rock`, read by `settle`.
@group(0) @binding(1) var<storage, read_write> raw: array<f32>;

/// The top slice of the previous slab after settling, which lets `settle` carry on where the slab below ended.
@group(0) @binding(2) var<storage, read_write> below: array<f32>;

/// The finished slab as 16-bit floats, two voxels to a word, laid out for the copy into the texture.
@group(0) @binding(3) var<storage, read_write> packed: array<u32>;

/// Three planes of heights: the column centre and two neighbours 4 mm away for the slope.
@group(0) @binding(4) var<storage, read_write> heights: array<f32>;

const SPACING = 0.004;

/// Keep the shape as it is, overhangs and all. For rock whose relief cannot come loose (see headland.wgsl).
override OVERHANGS: bool = false;

/// Stage 1: every slice shares these samples. One invocation per sample also keeps the compiler from
/// inlining the entire terrain formula three times in the voxel shader.
@compute @workgroup_size(8, 8, 1)
fn ground(@builtin(global_invocation_id) sampleIndex: vec3u) {
  let p = slab.origin.xy + (vec2f(sampleIndex.xy) + 0.5) * slab.voxel;
  let offset = vec2f(vec2<bool>(sampleIndex.z == 1u, sampleIndex.z == 2u)) * SPACING;
  heights[(sampleIndex.z * slab.size.y + sampleIndex.y) * slab.size.x + sampleIndex.x] = terrain_height(p + offset);
}

@compute @workgroup_size(8, 8, 1)
fn rock(@builtin(global_invocation_id) voxelIndex: vec3u) {
  let p = slab.origin + (vec3f(vec3u(voxelIndex.xy, voxelIndex.z + slab.firstSlice)) + 0.5) * slab.voxel;
  let column = voxelIndex.y * slab.size.x + voxelIndex.x;
  let plane = slab.size.x * slab.size.y;
  let height = heights[column];
  let slope = (vec2f(heights[column + plane], heights[column + 2u * plane]) - height) / SPACING;
  // Beside a steep slope the ground is closer sideways than it is vertically.
  let distanceToGround = (p.z - height) / sqrt(1.0 + dot(slope, slope));
  raw[voxelIndex.z * plane + column] = rock_field(p, distanceToGround);
}

/// Stage 2: remove rock that nothing supports.
///
/// Displacing a surface in 3D can leave plates and crumbs hanging in the air. Every column is therefore walked from
/// the bottom up. Once it has left the rock, it stays at least that clear of it all the way up, so a value may no
/// longer drop and turn negative again. Everything that remains rests on the sea bed. The price is that overhangs
/// disappear as well.
///
/// One invocation handles two neighbouring columns, because two 16-bit values share a word of `packed`.
@compute @workgroup_size(8, 8, 1)
fn settle(@builtin(global_invocation_id) columnPair: vec3u) {
  // Index of the first of the two columns within a slice, and the number of voxels in a slice.
  let column = columnPair.y * slab.size.x + columnPair.x * 2u;
  let sliceSize = slab.size.x * slab.size.y;

  // The settled distance of the voxel below, for both columns. It starts out negative, "inside rock", at the very
  // bottom.
  var settled = vec2f(-1.0);
  if (slab.firstSlice > 0u) {
    settled = vec2f(below[column], below[column + 1u]);
  }

  for (var slice = 0u; slice < 8u; slice++) {
    let index = slice * sliceSize + column;
    let shape = vec2f(raw[index], raw[index + 1u]);

    // Still in the rock below: take the shape as it is. Already in the open: never come closer to rock again.
    settled = select(shape, max(shape, settled), (settled > vec2f(0)) & vec2<bool>(!OVERHANGS));
    packed[index / 2u] = pack2x16float(settled);
  }

  // Hand the top slice on to the next slab.
  below[column] = settled.x;
  below[column + 1u] = settled.y;
}
