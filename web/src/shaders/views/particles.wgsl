// Particles: a dark backdrop; foam.wgsl and drops.wgsl draw the particles on top.
fn view_particles(s: Surf) -> vec3f { return select(vec3f(0.010) * s.ao * s.solid, vec3f(0.004, 0.018, 0.035) * (0.6 + 0.8 * max(s.n.z, 0.0)), s.water); }
