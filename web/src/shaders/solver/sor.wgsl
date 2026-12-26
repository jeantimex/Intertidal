// One half sweep of red-black over-relaxation.
struct Row { cell: u32, rhs: f32, inv: f32, w: array<f32, 6> }
struct Sweep { omega: f32, color: u32, a: f32, b: f32 }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> rows: array<Row>;
@group(0) @binding(2) var<storage, read_write> R: array<f32>;
@group(0) @binding(3) var<storage, read> cnt: array<u32, 4>;
@group(0) @binding(4) var<uniform> W: Sweep;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= cnt[W.color]) { return; } let q = rows[W.color * (arrayLength(&rows) / 2u) + g.x]; let c = q.cell; let sx = P.n.z; let sy = P.n.x * P.n.z; let p = R[c];
  let s = q.w[0] * R[c - sx] + q.w[1] * R[c - sy] + q.w[2] * R[c - 1u] + q.w[3] * R[c + sx] + q.w[4] * R[c + sy] + q.w[5] * R[c + 1u];
  R[c] = p + W.omega * ((q.rhs + s) * q.inv - p);
}
