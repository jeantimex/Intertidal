/*
 * Particles to grid: every particle hands its mass and momentum to the faces around it. First kernel of a step.
 *
 * Adding to the grid from thousands of threads needs atomic operations, which are slow on storage buffers. But the
 * particles are sorted (sort.wgsl), so the 256 particles of a workgroup sit close together. Each workgroup therefore
 * adds up its own small window of the grid in fast workgroup memory and writes that once at the end.
 *
 * Sums are integers in fixed point. WebGPU has no atomic floats, and integer sums do not depend on the order in which
 * threads add, so the same run always gives the same water.
 */

/// Where a liquid particle is. Kept apart from Motion because most kernels need only one of the two.
struct Particle {
  /// Metres. x <= 0 marks an unused slot.
  position: vec3f,
  /// Random number that stays with the particle for life.
  id: u32,
}

/// Velocity of a particle and how it changes around the particle (the APIC matrix). The gradient has one row per
/// velocity component; vxDyz, for example, holds d(vx)/dy and d(vx)/dz. The odd split fits the 16-byte alignment of
/// vec3f, so that nothing is wasted on padding.
struct Motion {
  /// m/s
  velocity: vec3f,
  /// All gradients in 1/s.
  vxDx: f32,
  vxDyz: vec2f,
  vyDxy: vec2f,
  vyDz: f32,
  vzDx: f32,
  vzDyz: vec2f,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
/// Output: per cell the masses on its lower x, y and z face, then the momenta, all times FIXED_POINT. Zeroed before.
@group(0) @binding(2) var<storage, read_write> gridSums: array<atomic<i32>>;
/// Output: number of particles in each cell. Zeroed before.
@group(0) @binding(3) var<storage, read_write> cellCounts: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read> motions: array<Motion>;

/// Fixed-point scale: 1.0 is stored as 65536.
const FIXED_POINT = 65536.0;

/// Edge of the window in cells: one sorting block of 4 cells, and 2 cells on either side for particles that have
/// moved since the last sort and for the faces around them.
const SIZE = 8u;

/// The window: 8^3 cells with 6 sums each. WebGPU sets workgroup memory to zero.
var<workgroup> window: array<atomic<i32>, 3072>;

/// Grid cell of the window's lower corner.
var<workgroup> windowStart: vec3i;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) localIndex: u32) {
  let i = id.x + id.y * 65536u;
  var particle = Particle(vec3f(-1), 0u);
  if (i < params.maxParticles) {
    particle = particles[i];
  }

  // Place the window around the block of the particle in the middle of the workgroup.
  if (localIndex == 128u) {
    windowStart = vec3i(vec3u(max(particle.position, vec3f(0)) * params.invDx * 0.25) * 4u) - 2;
  }
  let origin = workgroupUniformLoad(&windowStart);

  if (particle.position.x > 0.0) {
    let motion = motions[i];
    let cell = vec3u(particle.position * params.invDx);
    atomicAdd(&cellCounts[(cell.y * params.gridSize.x + cell.x) * params.gridSize.z + cell.z], 1u);

    // Rows of the velocity gradient, one per velocity component.
    let gradient =
      array(vec3f(motion.vxDx, motion.vxDyz), vec3f(motion.vyDxy, motion.vyDz), vec3f(motion.vzDx, motion.vzDyz));

    // The three velocity components live on different faces, so each has its own grid, shifted by half a cell.
    for (var axis = 0u; axis < 3u; axis++) {
      var shift = vec3f(0.5);
      shift[axis] = 0.0;
      let gridPosition = particle.position * params.invDx - shift;
      let base = vec3u(gridPosition);
      let fraction = gridPosition - vec3f(base);

      // Does the whole 2 x 2 x 2 stencil lie inside the window?
      let inWindow = vec3i(base) - origin;
      let fits = all(inWindow >= vec3i(0)) && all(inWindow < vec3i(i32(SIZE) - 1));

      for (var n = 0u; n < 8u; n++) {
        // Trilinear weight of this face.
        let offset = vec3u(n & 1u, (n >> 1u) & 1u, n >> 2u);
        let weights = mix(1.0 - fraction, fraction, vec3f(offset));
        let weight = weights.x * weights.y * weights.z;

        // APIC: the velocity this particle suggests at the face is its own plus gradient times distance. Without the
        // second term (apic = 0) it is PIC, which averages all rotation away and makes water look thick.
        let faceVelocity =
          motion.velocity[axis] + dot(gradient[axis], (vec3f(offset) - fraction) * params.dx) * params.apic;

        // Every particle has mass 1; only ratios matter.
        let mass = i32(weight * FIXED_POINT);
        let momentum = i32(weight * faceVelocity * FIXED_POINT);

        if (fits) {
          let node = vec3u(inWindow) + offset;
          let slot = ((node.y * SIZE + node.x) * SIZE + node.z) * 6u + axis;
          atomicAdd(&window[slot], mass);
          atomicAdd(&window[slot + 3u], momentum);
        } else {
          // Stragglers write straight to the grid.
          let slot =
            (((base.y + offset.y) * params.gridSize.x + base.x + offset.x) * params.gridSize.z
              + base.z
              + offset.z) * 6u + axis;
          atomicAdd(&gridSums[slot], mass);
          atomicAdd(&gridSums[slot + 3u], momentum);
        }
      }
    }
  }

  // All particles are done: the 256 invocations share the 512 cells of the window and add them to the grid.
  workgroupBarrier();
  for (var k = localIndex; k < SIZE * SIZE * SIZE; k += 256u) {
    let node = vec3i(vec3u((k / SIZE) % SIZE, k / (SIZE * SIZE), k % SIZE)) + origin;
    if (any(node < vec3i(0)) || any(node >= vec3i(params.gridSize))) {
      continue;
    }

    let slot = ((u32(node.y) * params.gridSize.x + u32(node.x)) * params.gridSize.z + u32(node.z)) * 6u;
    for (var n = 0u; n < 6u; n++) {
      let value = atomicLoad(&window[k * 6u + n]);
      if (value != 0) {
        atomicAdd(&gridSums[slot + n], value);
      }
    }
  }
}
