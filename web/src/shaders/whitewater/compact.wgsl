// Lists of airborne droplets and of foam/bubbles, with indirect draw arguments.
struct Pos { x: vec3f, id: u32 }
struct Motion { v: vec3f, ax: f32, a: vec2f, b: vec2f, bz: f32, cx: f32, c: vec2f } // velocity and its gradient, row by row
struct Dif { x: vec3f, life: f32, v: vec3f, bits: u32 }
struct Drop { x: vec3f, r: f32, v: vec3f, id: u32 }
struct Draw { verts: u32, inst: atomic<u32>, a: u32, b: u32 }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> pos: array<Pos>;
@group(0) @binding(2) var<storage, read> dif: array<Dif>;
@group(0) @binding(3) var<storage, read> surf: array<f32>;
@group(0) @binding(4) var<storage, read_write> drops: array<Drop>;
@group(0) @binding(5) var<storage, read_write> foam: array<u32>;
@group(0) @binding(6) var<storage, read_write> draw: array<Draw, 4>; // droplets, foam, a plain count of spray, visible bubbles
@group(0) @binding(7) var<storage, read> mom: array<Motion>;
@group(0) @binding(8) var<storage, read_write> domes: array<u32>;
fn dens(x: vec3f) -> f32 { let c = min(vec3u(x / P.vox), P.rn - 1u); return surf[(c.z * P.rn.y + c.y) * P.rn.x + c.x]; }
fn add(d: Drop) { let i = atomicAdd(&draw[0].inst, 1u); if (i < arrayLength(&drops)) { drops[i] = d; } else { atomicSub(&draw[0].inst, 1u); } }
@compute @workgroup_size(256) fn liquid(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x + g.y * 65536u; if (i >= P.maxP) { return; } let q = pos[i]; if (q.x.x <= 0.0 || band(q.x.xy) > 0.5) { return; }
  // Only what is clear of the water counts, and it fades in: particles in the surface hover around any single limit and would blink.
  let o = 2.5 * P.vox; var near = max(dens(q.x), dens(q.x - vec3f(0, 0, o))); if (near > 0.2) { return; }
  near = max(near, max(max(dens(q.x + vec3f(o, 0, 0)), dens(q.x - vec3f(o, 0, 0))), max(dens(q.x + vec3f(0, o, 0)), dens(q.x - vec3f(0, o, 0)))));
  let clear = 1.0 - step2(0.05, 0.20, near); if (clear <= 0.02) { return; } let h = hash1(q.id); add(Drop(q.x, (0.5 + 2.2 * h * h * h) * 1e-3 * clear, mom[i].v, q.id));
}
@compute @workgroup_size(256) fn white(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x + g.y * 65536u; if (i >= P.maxD) { return; } let q = dif[i]; if (q.life <= 0.0) { return; }
  if ((q.bits & 3u) == 0u) { atomicAdd(&draw[2].inst, 1u); let h = hash1(q.bits >> 2u); add(Drop(q.x, (0.4 + 1.2 * h * h * h) * 1e-3, q.v, q.bits >> 2u)); } else {
    foam[atomicAdd(&draw[1].inst, 1u)] = i;
    if (dome_radius(q.bits >> 2u, q.life) > 0.0) { let k = atomicAdd(&draw[3].inst, 1u); if (k < arrayLength(&domes)) { domes[k] = i; } else { atomicSub(&draw[3].inst, 1u); } }
  }
}
