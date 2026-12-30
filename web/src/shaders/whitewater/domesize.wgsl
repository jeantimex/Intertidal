/// How many specks are drawn for one foam particle. The light levels of detail have few particles. One large speck for
/// each would blur every edge and close the small holes, while a few small ones in the same place keep foam fine. Only
/// drawing knows about them. Keep in step with foamCopies() in sim.ts.
fn foam_copies() -> u32 {
  return max(u32(0.8e6 / f32(params.maxWhitewater) + 0.5), 1u);
}

/// Which speck of its particle a vertex belongs to (x), and which corner of the square it is (y). All squares of a
/// particle are one triangle strip. Repeating the first and last corner of each joins them with triangles of no area.
fn foam_corner(vertex: u32) -> vec2u {
  if (foam_copies() == 1u) {
    return vec2u(0u, vertex);
  }
  return vec2u(vertex / 6u, clamp(vertex % 6u, 1u, 4u) - 1u);
}

/// Where a speck sits relative to its particle, in metres. `radius` is that of a speck. They spread over the area that one
/// large speck would cover, each in its own sector.
fn foam_scatter(id: u32, copy: u32, radius: f32) -> vec3f {
  let copies = f32(foam_copies());
  if (copies == 1.0) {
    return vec3f(0);
  }
  let random = hash3(i32(id), i32(copy), 29);
  let angle = 6.2832 * (hash1(id ^ 0x1e35u) + (f32(copy) + 0.7 * hash1(random)) / copies);
  let reach = radius * 1.7 * sqrt(copies) * sqrt(hash1(random + 1u));
  return vec3f(cos(angle), sin(angle), 0.0) * reach;
}
