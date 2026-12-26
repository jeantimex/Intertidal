// The rock formula is only accurate close to the surface. Beside a cliff it reports the drop to the sea bed instead of the
// wall next to it, and rays step straight through. This measures real clearance on a grid of half the resolution.
struct Slab { origin: vec3f, vox: f32, size: vec3u, z0: u32 }
@group(0) @binding(0) var<uniform> S: Slab;
@group(0) @binding(1) var rockTex: texture_3d<f32>;
@group(0) @binding(2) var<storage, read_write> src: array<f32>;
@group(0) @binding(3) var<storage, read_write> dst: array<f32>;
@group(0) @binding(4) var<storage, read_write> packed: array<u32>;
override STRIDE: i32 = 1;
override SIDE: f32 = 1.0; // 1 measures the open side, -1 the inside; the solver averages across the surface, so both must be right
fn at(c: vec3i, n: vec3i) -> u32 { return u32((c.z * n.y + c.y) * n.x + c.x); }
@compute @workgroup_size(4, 4, 4) fn seed(@builtin(global_invocation_id) g: vec3u) {
  let c = vec3i(g); let n = vec3i(S.size / 2u); if (any(c >= n)) { return; }
  var d = 1e3; for (var i = 0; i < 8; i++) { d = min(d, SIDE * textureLoad(rockTex, c * 2 + vec3i(i & 1, (i >> 1u) & 1, i >> 2u), 0).r); }
  dst[at(c, n)] = max(d, 0.0);
}
@compute @workgroup_size(4, 4, 4) fn spread(@builtin(global_invocation_id) g: vec3u) {
  let c = vec3i(g); let n = vec3i(S.size / 2u); if (any(c >= n)) { return; }
  var d = src[at(c, n)];
  for (var i = 0; i < 27; i++) {
    let o = (vec3i(i % 3, (i / 3) % 3, i / 9) - 1) * STRIDE; let q = c + o; if (any(q < vec3i(0)) || any(q >= n)) { continue; }
    d = min(d, src[at(q, n)] + length(vec3f(o)) * 2.0 * S.vox);
  }
  dst[at(c, n)] = d;
}
fn capped(p: vec3i, n: vec3i) -> f32 { let d = SIDE * textureLoad(rockTex, p, 0).r; return SIDE * min(d, src[at(p / 2, n)] + 3.5 * S.vox); } // cells count from their nearest corner
@compute @workgroup_size(8, 8, 1) fn limit(@builtin(global_invocation_id) g: vec3u) {
  let p = vec3i(i32(g.x) * 2, i32(g.y), i32(g.z + S.z0)); let n = vec3i(S.size / 2u);
  packed[(g.z * S.size.y + g.y) * (S.size.x / 2u) + g.x] = pack2x16float(vec2f(capped(p, n), capped(p + vec3i(1, 0, 0), n)));
}
