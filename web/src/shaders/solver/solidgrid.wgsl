// The solver takes its rock from the same volume that is drawn, so water and picture always agree.
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read_write> A: array<f32>;
@group(0) @binding(2) var rockTex: texture_3d<f32>;
@group(0) @binding(3) var lin: sampler;
@compute @workgroup_size(4, 4, 8) fn sample_field(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= P.n)) { return; }
  A[(g.y * P.n.x + g.x) * P.n.z + g.z] = textureSampleLevel(rockTex, lin, (vec3f(g) * P.dx - ROCK_ORG) / ROCK_SIZE, 0.0).r - 0.001;
}
