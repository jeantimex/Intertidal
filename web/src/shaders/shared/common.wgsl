// Shared parameters and noise. Grid index = (j*nx + i)*nz + k (vertical columns contiguous), as in the Rust solver.
struct Params {
  n: vec3u, maxP: u32,
  rn: vec3u, maxD: u32,       // render grid (dx/2), x padded for texture copies
  wn: vec3u, step: u32,       // coarse volume grid (2 dx)
  fn_: vec2u, foamCell: f32, dx: f32,
  dt: f32, invDx: f32, vox: f32, time: f32,
  swell: vec4f,               // phase a, phase b, amplitude scale, foam amount
  pointer: vec4f,             // xyz, radius
  push: vec4f,                // velocity xyz, strength
  surge: array<vec4f, 8>,     // time since arrival, amplitude, width
  chopK: array<vec4f, 12>,    // kx, ky, k, omega
  chopA: array<vec4f, 12>,    // amplitude, phase now
  // Panel settings (settings.ts), all 1 by default
  seaFoam: f32, spray: f32, shear: f32, fast: f32,          // whitewater birth: open-sea foam, spray share, thresholds
  foamLife: f32, spread: f32, bubbleLife: f32, rise: f32,
  drag: f32, apic: f32, cohesion: f32, calm: f32, // spray air drag; 1 = APIC, 0 = PIC; how strongly foam clings together; 0 at normal waves, 1 on a flat sea
  bubble: f32,                // size of the bubbles that show as domes
}
const DOMAIN = vec3f(2.076, 1.74, 0.876);
const SEA = 0.34;
const PPC = 8.0;

fn hash3(x: i32, y: i32, z: i32) -> u32 {
  var h = (bitcast<u32>(x) * 0x8da6b343u) ^ (bitcast<u32>(y) * 0xd8163841u) ^ (bitcast<u32>(z) * 0xcb1ab31fu);
  h ^= h >> 15u; h *= 0x2c1b3c6du; h ^= h >> 12u; h *= 0x297a2d39u; return h ^ (h >> 15u);
}
fn hash1(x: u32) -> f32 { return f32(hash3(bitcast<i32>(x), 71, 13) >> 8u) / 16777216.0; }
fn ng(h: u32, d: vec3f) -> f32 {
  return dot(vec3f(vec3u(h & 1023u, (h >> 10u) & 1023u, (h >> 20u) & 1023u)) * (2.0 / 1023.0) - 1.0, d);
}
fn noise(p: vec3f) -> f32 {
  let f = floor(p); let c = vec3i(f); let d = p - f; let u = d * d * d * (d * (d * 6.0 - 15.0) + 10.0);
  let a = mix(ng(hash3(c.x, c.y, c.z), d), ng(hash3(c.x + 1, c.y, c.z), d - vec3f(1, 0, 0)), u.x);
  let b = mix(ng(hash3(c.x, c.y + 1, c.z), d - vec3f(0, 1, 0)), ng(hash3(c.x + 1, c.y + 1, c.z), d - vec3f(1, 1, 0)), u.x);
  let e = mix(ng(hash3(c.x, c.y, c.z + 1), d - vec3f(0, 0, 1)), ng(hash3(c.x + 1, c.y, c.z + 1), d - vec3f(1, 0, 1)), u.x);
  let g = mix(ng(hash3(c.x, c.y + 1, c.z + 1), d - vec3f(0, 1, 1)), ng(hash3(c.x + 1, c.y + 1, c.z + 1), d - vec3f(1, 1, 1)), u.x);
  return 1.5 * mix(mix(a, b, u.y), mix(e, g, u.y), u.z);
}
fn fbm(p0: vec3f, oct: i32) -> f32 {
  var p = p0; var a = 0.5; var s = 0.0;
  for (var i = 0; i < oct; i++) { s += a * noise(p); p = p * 2.03 + vec3f(17.3, 5.1, 9.7); a *= 0.5; }
  return s;
}
fn ridged(p0: vec3f, oct: i32) -> f32 {
  var p = p0; var a = 0.5; var s = 0.0; var prev = 1.0;
  for (var i = 0; i < oct; i++) {
    var n = 1.0 - min(abs(noise(p) * 1.4), 1.0); n *= n; s += a * n * prev; prev = n;
    p = p * 2.11 + vec3f(3.3, 15.1, 7.7); a *= 0.55;
  }
  return s;
}
fn step2(a: f32, b: f32, x: f32) -> f32 { let t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); } // smoothstep valid for a > b
