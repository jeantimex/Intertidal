/*
 * Second smoothing pass (the same as surfblur.wgsl), which also packs the result for the copy into a texture.
 *
 * When:   once per drawn frame, on listed blocks, after surfblur.wgsl.
 * Input:  densityIn. Output: densityOut in full precision for later kernels, and packedSurface with 16 bits per
 *         voxel, which Sim.surface() copies into the 3D texture the renderer reads.
 * Two half-precision numbers fit into one 32-bit word, so each invocation handles two voxels next to each other along
 * x.
 */

/// Simulation parameters (common.wgsl).
@group(0) @binding(0) var<uniform> params: Params;
/// Density after the first pass, one value per voxel, x fastest.
@group(0) @binding(1) var<storage, read> densityIn: array<f32>;
/// The finished density.
@group(0) @binding(2) var<storage, read_write> densityOut: array<f32>;
/// The same as half-precision numbers, two per word.
@group(0) @binding(3) var<storage, read_write> packedSurface: array<u32>;

/// Smoothed value of one voxel: 60 % of the way towards the mean of its six neighbours. `index` is its place in
/// memory.
fn smooth_at(voxel: vec3u, index: u32) -> f32 {
  let strideY = params.surfaceSize.x;
  let strideZ = params.surfaceSize.x * params.surfaceSize.y;
  let own = densityIn[index];

  // At the border of the grid some neighbours are missing, so nothing is changed.
  if (any(voxel == vec3u(0)) || any(voxel == params.surfaceSize - 1u)) {
    return own;
  }

  return
    mix(
      own,
      (densityIn[index - 1u]
        + densityIn[index + 1u]
        + densityIn[index - strideY]
        + densityIn[index + strideY]
        + densityIn[index - strideZ]
        + densityIn[index + strideZ]) / 6.0,
      0.6,
    );
}

/// Smooth and store two voxels. The workgroup is only 4 wide along x and still covers 8 voxels.
@compute @workgroup_size(4, 8, 4)
fn main(@builtin(workgroup_id) workgroup: vec3u, @builtin(local_invocation_id) local: vec3u) {
  let voxel = block_origin(workgroup) + vec3u(local.x * 2u, local.yz);
  let x = voxel.x;
  if (x >= params.surfaceSize.x || voxel.y >= params.surfaceSize.y || voxel.z >= params.surfaceSize.z) {
    return;
  }

  let index = (voxel.z * params.surfaceSize.y + voxel.y) * params.surfaceSize.x + x;
  let pair = vec2f(smooth_at(vec3u(x, voxel.yz), index), smooth_at(vec3u(x + 1u, voxel.yz), index + 1u));
  densityOut[index] = pair.x;
  densityOut[index + 1u] = pair.y;
  packedSurface[index / 2u] = pack2x16float(pair);
}
