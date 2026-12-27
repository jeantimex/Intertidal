/*
 * SPH, neighbour search: sorts the particles by grid cell, in every substep. Afterwards the particles of any cell sit
 * next to each other, and neighbours are found by reading 3 x 3 stretches of three cells.
 *
 * A counting sort, as in sort.wgsl, but with one bin per cell. That makes millions of bins, so the running total is
 * built in two levels: groups of 256 bins, and blocks of 256 groups.
 *   group_sums   add up the counts of each group
 *   block_sums   running total of the groups within each block
 *   scan         running total over the blocks
 *   spread       every bin learns where its particles start
 *   place        copy every particle to its place
 */

struct Particle {
  /// Metres. x <= 0 marks an unused slot.
  position: vec3f,
  /// Random number that stays with the particle for life.
  id: u32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read> sphVelocities: array<vec4f>;
/// Counts at first, then where each bin starts. After place(), where each bin ends.
@group(0) @binding(3) var<storage, read_write> sphBins: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> sphGroups: array<u32>;
@group(0) @binding(5) var<storage, read_write> sphBlocks: array<u32>;
/// Output. Holds the places the particles are heading for, not the ones they have.
@group(0) @binding(6) var<storage, read_write> sortedParticles: array<Particle>;
/// Output, in the same order.
@group(0) @binding(7) var<storage, read_write> sphSortedVelocities: array<vec4f>;
/// Stack of unused slots: the count first, then the slots.
@group(0) @binding(8) var<storage, read_write> freeSlots: array<u32>;

@compute @workgroup_size(64)
fn group_sums(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&sphGroups)) {
    return;
  }
  var sum = 0u;
  for (var i = 0u; i < 256u; i++) {
    sum += atomicLoad(&sphBins[id.x * 256u + i]);
  }
  sphGroups[id.x] = sum;
}

@compute @workgroup_size(64)
fn block_sums(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&sphBlocks)) {
    return;
  }
  var total = 0u;
  for (var i = id.x * 256u; i < min((id.x + 1u) * 256u, arrayLength(&sphGroups)); i++) {
    let count = sphGroups[i];
    sphGroups[i] = total;
    total += count;
  }
  sphBlocks[id.x] = total;
}

@compute @workgroup_size(1)
fn scan() {
  var total = 0u;
  for (var i = 0u; i < arrayLength(&sphBlocks); i++) {
    let count = sphBlocks[i];
    sphBlocks[i] = total;
    total += count;
  }
}

@compute @workgroup_size(64)
fn spread(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&sphGroups)) {
    return;
  }
  var total = sphBlocks[id.x / 256u] + sphGroups[id.x];
  for (var i = id.x * 256u; i < (id.x + 1u) * 256u; i++) {
    let count = atomicLoad(&sphBins[i]);
    atomicStore(&sphBins[i], total);
    total += count;
  }
}

@compute @workgroup_size(256)
fn place(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u;
  if (i >= params.maxParticles) {
    return;
  }

  let particle = particles[i];
  let velocity = sphVelocities[i];
  if (particle.position.x > 0.0) {
    let ahead = particle.position + velocity.xyz * (LOOK_AHEAD * params.substep);
    let destination = atomicAdd(&sphBins[bin_index(bin_cell(ahead))], 1u);
    sortedParticles[destination] = Particle(ahead, particle.id);
    sphSortedVelocities[destination] = velocity;
  } else {
    // Unused slots go to the end. The first one is also the number of particles.
    let destination = atomicAdd(&sphBins[params.gridSize.x * params.gridSize.y * params.gridSize.z], 1u);
    sortedParticles[destination] = Particle(vec3f(-1), 0u);
  }

  // Rebuild the stack of unused slots, which starts right after the particles.
  freeSlots[i + 1u] = params.maxParticles - 1u - i;
}
