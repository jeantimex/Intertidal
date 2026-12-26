override COLOR: u32 = 0u;
override OMEGA: f32 = 1.8;
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> A: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> R: array<vec2f>;
@group(0) @binding(3) var<storage, read> list: array<u32>;
@group(0) @binding(4) var<storage, read> cnt: array<u32, 4>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= cnt[COLOR]) { return; } let c = list[COLOR * (arrayLength(&list) / 2u) + g.x]; let sx = P.n.z; let sy = P.n.x * P.n.z;
  let a = A[c]; let r = R[c];
  let s = a.x * R[c - sx].x + a.y * R[c - sy].x + a.z * R[c - 1u].x + A[c + sx].x * R[c + sx].x + A[c + sy].y * R[c + sy].x + A[c + 1u].z * R[c + 1u].x;
  R[c].x = r.x + OMEGA * ((r.y + s) * a.w - r.x);
}
