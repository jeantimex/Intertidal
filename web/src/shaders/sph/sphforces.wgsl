/*
 * SPH, start of a substep: gravity, waves and the pointer change the velocities, and the particles are counted into
 * the bins of the neighbour search.
 *
 * `load` runs once per step and fetches the velocities, `main` once per substep. Next comes sphsort.wgsl.
 */

struct Particle {
  /// Metres. x <= 0 marks an unused slot.
  position: vec3f,
  /// Random number that stays with the particle for life.
  id: u32,
}

/// See g2p.wgsl. Only the velocity is used here.
struct Motion {
  velocity: vec3f,
  vxDx: f32,
  vxDyz: vec2f,
  vyDxy: vec2f,
  vyDz: f32,
  vzDx: f32,
  vzDyz: vec2f,
}

/// State of the level control, see level.wgsl.
struct WaterLevel {
  lift: f32,
  level: f32,
  pad0: f32,
  pad1: f32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read> motions: array<Motion>;
/// Velocities in m/s, in the order of `particles`.
@group(0) @binding(3) var<storage, read_write> sphVelocities: array<vec4f>;
/// Particles per bin. Zeroed before.
@group(0) @binding(4) var<storage, read_write> sphBins: array<atomic<u32>>;
@group(0) @binding(5) var<storage, read> waterLevel: WaterLevel;

@compute @workgroup_size(256)
fn load(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u;
  if (i < params.maxParticles) {
    sphVelocities[i] = vec4f(motions[i].velocity, 0);
  }
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u;
  if (i >= params.maxParticles) {
    return;
  }
  let position = particles[i].position;
  if (position.x <= 0.0) {
    // The last bin collects the unused slots.
    atomicAdd(&sphBins[params.gridSize.x * params.gridSize.y * params.gridSize.z], 1u);
    return;
  }

  let dt = params.substep;
  var v = sphVelocities[i].xyz;
  v.z -= 9.81 * dt;

  // The rules below are those of gridupdate.wgsl, applied to particles instead of cells.
  v *= 1.0 - 3.0 * params.calm * dt;

  let band = wave_band(position.xy);
  if (band > 0.0) {
    let current = clamp(waterLevel.lift * 8.0, -0.4, 0.6);
    let wave = wave_velocity(position) + vec3f(WAVE_DIRECTION * current, 0.0);
    v = mix(v, wave, max(band * min(dt * 60.0, 1.0), smooth_ramp(0.9, 1.0, band)));
  }

  if (params.push.w > 0.0) {
    let offset = position - params.pointer.xyz;
    let strength = params.push.w * exp(-dot(offset, offset) / (params.pointer.w * params.pointer.w));
    // The strength is meant per step.
    v = mix(v, params.push.xyz, min(strength * dt / params.dt, 1.0));
  }

  sphVelocities[i] = vec4f(v, 0);
  atomicAdd(&sphBins[bin_index(bin_cell(position + v * (LOOK_AHEAD * dt)))], 1u);
}
