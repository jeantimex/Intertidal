// Particles -> fine density grid (x-fastest so it can be copied into a texture).
struct Particle { x: vec3f, id: u32, v: vec3f, pad: f32, c0: vec4f, c1: vec4f, c2: vec4f }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> parts: array<Particle>;
@group(0) @binding(2) var<storage, read> fill: array<f32>;
@group(0) @binding(3) var<storage, read_write> dens: array<atomic<u32>>;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x + g.y * 65536u; if (i >= P.maxP) { return; } let q = parts[i].x; if (q.x <= 0.0) { return; }
  let c = vec3u(q * P.invDx); if (fill[(c.y * P.n.x + c.x) * P.n.z + c.z] > 0.985) { return; } // buried: filled in by resolve
  let p = q / P.vox - 0.5; let lo = vec3i(ceil(p - 2.5)); let ih = 1.0 / 6.25;
  for (var z = 0; z < 5; z++) { for (var y = 0; y < 5; y++) { for (var x = 0; x < 5; x++) {
    let v = lo + vec3i(x, y, z); let d = vec3f(v) - p; let t = 1.0 - dot(d, d) * ih; if (t <= 0.0 || any(v < vec3i(0)) || any(v >= vec3i(P.rn))) { continue; }
    let u = vec3u(v); atomicAdd(&dens[(u.z * P.rn.y + u.y) * P.rn.x + u.x], u32(t * t * t * 4096.0));
  } } }
}
