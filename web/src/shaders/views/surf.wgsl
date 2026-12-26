// Inputs from the earlier passes, shared by every view.
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var tDry: texture_2d<f32>;
@group(0) @binding(2) var tWet: texture_2d<f32>;
@group(0) @binding(3) var tMisc: texture_2d<f32>;
@group(0) @binding(4) var tRock: texture_2d<f32>;
@group(0) @binding(5) var tN: texture_2d<f32>;
@group(0) @binding(6) var tT: texture_2d<f32>;
@group(0) @binding(7) var tFoam: texture_2d<f32>;
@group(0) @binding(8) var tWide: texture_2d<f32>;
@group(0) @binding(10) var tDome: texture_2d<f32>;
@group(0) @binding(9) var volTex: texture_3d<f32>;
fn vol(p: vec3f) -> vec2f { return textureSampleLevel(volTex, lin, p / (vec3f(textureDimensions(volTex)) * 2.0 * P.dx), 0.0).rg; }
/// Everything a view needs to know about the visible surface at one pixel.
struct Surf { pos: vec3f, t: f32, d: vec3f, foam: f32, n: vec3f, wide: f32, nf: vec3f, ao: f32, ip: vec2i, water: bool, near: bool, clay: f32, solid: f32, xy: vec2f, dome: f32, sheet: f32, ns: vec3f, dens: f32, milk: f32, cell: f32 } // cell: height of the tiny bubble of fine foam here, 0 in the gaps; sheet, ns: fine foam alone, its opacity and normal; dens: foam piled up along the ray; milk: 0 a clear bubble, 1 a white one; dome: a visible bubble covers this pixel; less for tiny ones
fn hgt(ip: vec2i) -> f32 { let q = clamp(ip, vec2i(0), vec2i(V.res) - 1); let f = textureLoad(tFoam, q, 0); let uv = (vec2f(q) + 0.5) / V.res; return 0.0013 * (1.0 - exp(-f.r * 0.55)) + 0.0011 * f.a + 0.0075 * (1.0 - exp(-textureSampleLevel(tWide, lin, uv, 0.0).r * 0.30)) ; }
