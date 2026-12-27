/*
 * Between matrix.wgsl and sor.wgsl: turn the number of red and black rows into workgroup counts, so that the pressure
 * sweeps are dispatched only for cells that hold water. The GPU decides this itself; nothing is read back.
 */

/// Number of rows in the red list and in the black list. The other two entries are unused.
@group(0) @binding(1) var<storage, read> rowCounts: array<u32, 4>;
/// Output: two sets of indirect dispatch arguments, four words each: workgroups along x, y and z, and padding.
@group(0) @binding(2) var<storage, read_write> sweepArgs: array<u32, 8>;

@compute @workgroup_size(1)
fn main() {
  for (var color = 0u; color < 2u; color++) {
    // Round up to whole workgroups of 64 rows. 65535 is the most WebGPU allows along one axis.
    sweepArgs[color * 4u] = min((rowCounts[color] + 63u) / 64u, 65535u);
    sweepArgs[color * 4u + 1u] = 1u;
    sweepArgs[color * 4u + 2u] = 1u;
  }
}
