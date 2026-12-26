// Lists of airborne droplets and of foam/bubbles, with indirect draw arguments.
struct Particle { x: vec3f, id: u32, v: vec3f, pad: f32, c0: vec4f, c1: vec4f, c2: vec4f }
struct Dif { x: vec3f, life: f32, v: vec3f, bits: u32 }
struct Drop { x: vec3f, r: f32, v: vec3f, id: u32 }
struct Draw { verts: u32, inst: atomic<u32>, a: u32, b: u32 }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> parts: array<Particle>;
@group(0) @binding(2) var<storage, read> dif: array<Dif>;
@group(0) @binding(3) var<storage, read> surf: array<f32>;
@group(0) @binding(4) var<storage, read_write> drops: array<Drop>;
@group(0) @binding(5) var<storage, read_write> foam: array<u32>;
@group(0) @binding(6) var<storage, read_write> draw: array<Draw, 3>; // droplets, foam, and a plain count of spray
fn dens(x: vec3f) -> f32 { let c = min(vec3u(x / P.vox), P.rn - 1u); return surf[(c.z * P.rn.y + c.y) * P.rn.x + c.x]; }
fn add(d: Drop) { let i = atomicAdd(&draw[0].inst, 1u); if (i < arrayLength(&drops)) { drops[i] = d; } else { atomicSub(&draw[0].inst, 1u); } }
@compute @workgroup_size(256) fn liquid(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x + g.y * 65536u; if (i >= P.maxP) { return; } let q = parts[i]; if (q.x.x <= 0.0 || band(q.x.xy) > 0.5) { return; }
  if (dens(q.x) > 0.30) { return; } let h = hash1(q.id); add(Drop(q.x, (0.5 + 2.2 * h * h * h) * 1e-3, q.v, q.id));
}
@compute @workgroup_size(256) fn white(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x + g.y * 65536u; if (i >= P.maxD) { return; } let q = dif[i]; if (q.life <= 0.0) { return; }
  if ((q.bits & 3u) == 0u) { atomicAdd(&draw[2].inst, 1u); let h = hash1(q.bits >> 2u); add(Drop(q.x, (0.4 + 1.2 * h * h * h) * 1e-3, q.v, q.bits >> 2u)); } else { foam[atomicAdd(&draw[1].inst, 1u)] = i; }
}
