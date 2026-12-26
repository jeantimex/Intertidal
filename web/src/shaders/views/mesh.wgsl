// Mesh: nothing here is stored as triangles, so this works out the ones the surface would have on the solver's grid. Each cell
// splits into six tetrahedra; inside one the field is linear, which gives a flat face, and faces meet where planes cross.
fn mesh_field(p: vec3f, water: bool) -> f32 {
  if (!water) { return rock_sd(p); } if (inside_box(p.xy)) { return water_f(p); } return p.z - wave_eta(p.xy);
}
fn view_mesh(s: Surf) -> vec3f {
  if (s.solid == 0.0 && !s.water) { return vec3f(0.012, 0.016, 0.022); }
  let h = P.dx; var q = s.pos / h; let c = floor(q); let f = q - c;
  // Walk the cell corner to corner, along the largest fraction first: these four corners span the tetrahedron around q.
  var a = vec3f(1, 0, 0); if (f.y > f.x && f.y >= f.z) { a = vec3f(0, 1, 0); } else if (f.z > f.x && f.z > f.y) { a = vec3f(0, 0, 1); }
  var z = vec3f(0, 0, 1); if (f.x < f.y && f.x < f.z) { z = vec3f(1, 0, 0); } else if (f.y <= f.x && f.y < f.z) { z = vec3f(0, 1, 0); } if (all(a == z)) { z = a.yzx; }
  let b = vec3f(1) - a - z; let v0 = mesh_field(c * h, s.water); let v1 = mesh_field((c + a) * h, s.water); let v2 = mesh_field((c + a + b) * h, s.water); let v3 = mesh_field((c + 1.0) * h, s.water);
  let g = a * (v1 - v0) + b * (v2 - v1) + z * (v3 - v2); var n = s.n; if (dot(g, g) > 1e-12) { n = normalize(g); } if (dot(n, s.d) > 0.0) { n = normalize(n - s.d * (dot(n, s.d) + 0.02)); }
  // The drawn surface is smoother or rougher than the face; slide onto the face so edges come out straight.
  let off = (v0 + dot(g, f)) / max(dot(g, g), 1e-12); q -= clamp(off * length(g), -0.6, 0.6) * g / max(length(g), 1e-6);
  // Distance along the face to the nearest dividing plane, in pixels.
  let px = V.px * s.t / max(-dot(n, s.d), 0.3) / h; var near = 1e3; let e = vec3f(1, -1, 0);
  let planes = array<vec3f, 6>(e.xzz, e.zxz, e.zzx, e.xyz, e.zxy, e.xzy);
  for (var i = 0; i < 6; i++) { let k = planes[i]; let u = dot(q, k); let slope = length(k - n * dot(k, n)); near = min(near, abs(u - round(u)) / max(slope, 0.08)); }
  let line = (1.0 - step2(0.0, 0.62, near / px)) * step2(0.34, 0.08, px); // too dense to read far away
  let lit = 0.35 + 0.25 * n.z + 0.55 * max(dot(n, normalize(vec3f(-0.55, -0.25, 0.80))), 0.0);
  let face = select(vec3f(0.150, 0.140, 0.130), vec3f(0.030, 0.200, 0.250), s.water); let wire = select(vec3f(0.62, 0.50, 0.36), vec3f(0.45, 0.92, 0.95), s.water);
  return mix(face * lit, wire * (0.35 + 0.65 * lit), line * 0.7);
}
