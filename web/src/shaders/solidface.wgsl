@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> A: array<f32>;
@group(0) @binding(2) var<storage, read_write> F: array<vec4f>; // open fraction of the lower x, y, z faces; open volume
fn at(q: vec3u) -> f32 { let c = min(q, P.n - 1u); return A[(c.y * P.n.x + c.x) * P.n.z + c.z]; }
fn frac(a: f32, b: f32) -> f32 { if (a >= 0.0 && b >= 0.0) { return 1.0; } if (a < 0.0 && b < 0.0) { return 0.0; } return max(a, b) / abs(a - b); }
fn face(a: f32, b: f32, c: f32, d: f32) -> f32 { let w = 0.25 * (frac(a, b) + frac(b, c) + frac(c, d) + frac(d, a)); return select(w, 0.0, w < 0.06); }
@compute @workgroup_size(4, 4, 8) fn faces(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= P.n)) { return; } let x = vec3u(1, 0, 0); let y = vec3u(0, 1, 0); let z = vec3u(0, 0, 1);
  let a = at(g); let ax = at(g + x); let ay = at(g + y); let az = at(g + z); let axy = at(g + x + y); let ayz = at(g + y + z); let axz = at(g + x + z);
  let mid = (a + ax + ay + az + axy + ayz + axz + at(g + 1u)) / 8.0;
  F[(g.y * P.n.x + g.x) * P.n.z + g.z] = vec4f(face(a, ay, ayz, az), face(a, ax, axz, az), face(a, ax, axy, ay), step2(-0.5, 0.5, mid / P.dx));
}
