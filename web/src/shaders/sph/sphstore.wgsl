/*
 * SPH, after the last substep: the velocities go back to `motions`, where the rest of the simulation looks for them.
 * Next, p2g.wgsl adds the particles to the grid.
 */

/// Velocity of a particle and its gradient, see g2p.wgsl. The gradient follows in sphfinish.wgsl.
struct Motion {
  velocity: vec3f,
  vxDx: f32,
  vxDyz: vec2f,
  vyDxy: vec2f,
  vyDz: f32,
  vzDx: f32,
  vzDyz: vec2f,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> sphVelocities: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> motions: array<Motion>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x + id.y * 65536u;
  if (i < params.maxParticles) {
    motions[i] = Motion(sphVelocities[i].xyz, 0.0, vec2f(0), vec2f(0), 0.0, 0.0, vec2f(0));
  }
}
