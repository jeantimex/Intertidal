/*
 * First of two smoothing passes over the surface density. Single particles would otherwise show as bumps.
 *
 * When:   once per drawn frame, on listed blocks, after resolve.wgsl. surfpack.wgsl does the second pass.
 * Input:  densityIn. Output: densityOut.
 */

/// Simulation parameters (common.wgsl).
@group(0) @binding(0) var<uniform> params: Params;
/// Density before smoothing, one value per voxel, x fastest.
@group(0) @binding(1) var<storage, read> densityIn: array<f32>;
/// Density after smoothing.
@group(0) @binding(2) var<storage, read_write> densityOut: array<f32>;

/// Move one voxel 60 % of the way towards the mean of its six neighbours.
@compute @workgroup_size(8, 8, 4)
fn main(@builtin(workgroup_id) workgroup: vec3u, @builtin(local_invocation_id) local: vec3u) {
  let voxel = block_origin(workgroup) + local;
  if (any(voxel >= params.surfaceSize)) {
    return;
  }

  // Distances in memory to the next voxel along y and z (along x it is 1).
  let strideY = params.surfaceSize.x;
  let strideZ = params.surfaceSize.x * params.surfaceSize.y;
  let index = voxel.z * strideZ + voxel.y * strideY + voxel.x;
  let own = densityIn[index];

  // At the border of the grid some neighbours are missing, so nothing is changed.
  if (any(voxel == vec3u(0)) || any(voxel == params.surfaceSize - 1u)) {
    densityOut[index] = own;
    return;
  }

  densityOut[index] =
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
