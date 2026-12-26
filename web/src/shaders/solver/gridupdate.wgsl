struct State { lift: f32, level: f32, a: f32, b: f32 }
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> grid: array<i32>;
@group(0) @binding(2) var<storage, read_write> vel: array<vec4f>; // xyz, w = validity bits: 1<<a touched by particles, 8<<a divergence-free
@group(0) @binding(3) var<storage, read> S: State;
@compute @workgroup_size(4, 4, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= P.n)) { return; } let c = (g.y * P.n.x + g.x) * P.n.z + g.z;
  let m = vec3f(vec3i(grid[c * 6u], grid[c * 6u + 1u], grid[c * 6u + 2u])); let q = vec3f(vec3i(grid[c * 6u + 3u], grid[c * 6u + 4u], grid[c * 6u + 5u]));
  let ok = m > vec3f(8.0); var v = select(vec3f(0), q / max(m, vec3f(1)), ok); v *= 1.0 - 3.0 * P.calm * P.dt; if (ok.z) { v.z -= 9.81 * P.dt; }
  let p = vec3f(g) * P.dx; let h = 0.5 * P.dx; let b = band(p.xy + h);
  if (b > 0.0 && (any(ok) || b > 0.9)) {
    let lift = clamp(S.lift * 8.0, -0.4, 0.6); let r = max(b * min(P.dt * 60.0, 1.0), step2(0.9, 1.0, b));
    let t = vec3f(wave_vel(p + vec3f(0, h, h)).x + DIR.x * lift, wave_vel(p + vec3f(h, 0, h)).y + DIR.y * lift, wave_vel(p + vec3f(h, h, 0)).z);
    v = select(select(v, t, b > 0.9), mix(v, t, r), ok);
  }
  if (P.push.w > 0.0) { let d = p + h - P.pointer.xyz; let w = P.push.w * exp(-dot(d, d) / (P.pointer.w * P.pointer.w)); v = select(v, mix(v, P.push.xyz, min(w, 1.0)), ok); }
  vel[c] = vec4f(v, f32(u32(ok.x) + 2u * u32(ok.y) + 4u * u32(ok.z)));
}
