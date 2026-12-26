// Picks the view for each pixel. Every view lives in its own file and only sees a Surf.
@fragment fn main(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let ip = vec2i(fc.xy); let d = ray(fc.xy); let nn = textureLoad(tN, ip, 0); let water = nn.w > 0.5; let tr = textureLoad(tRock, ip, 0).r; let misc = textureLoad(tMisc, ip, 0);
  var t = tr; if (water) { t = textureLoad(tT, ip, 0).r; } let pos = V.eye + d * t; let n = nn.xyz; let near = t < 30.0;
  let foam = textureLoad(tFoam, ip, 0).r; let wide = textureSampleLevel(tWide, lin, fc.xy / V.res, 0.0).r; var a = 0.0; var nf = n;
  if (near && foam > 0.02) { let e = 1.0 + 0.25 * noise(pos * 210.0) + 0.35 * noise(pos * 520.0); a = step2(0.30, 1.15, foam * e * mix(0.35, 1.05, step2(0.06, 0.50, wide))) * select(0.6, 1.0, water); }
  if (water && !inside_box(pos.xy)) { let p = vec3f(pos.xy - DIR * 0.45 * V.time, V.time * 0.05) * 5.0; let q = p + noise(p * 1.3) * 0.7; a = max(a, step2(0.55, 1.0, (1.0 - abs(noise(q * 1.7) * 2.2)) * 0.65 + (1.0 - abs(noise(q * 4.3 + 3.0) * 2.2)) * 0.45) * step2(-0.05, 0.35, fbm(p * 0.6 + 20.0, 3)) * step2(-0.3, 0.3, noise(pos * 180.0)) * 0.9); }
  if (a > 0.0) {
    let s = V.px * t * 2.0; let g = vec2f(hgt(ip + vec2i(1, 0)) - hgt(ip - vec2i(1, 0)), hgt(ip - vec2i(0, 1)) - hgt(ip + vec2i(0, 1))) / s; let b0 = noise(pos * 330.0) + 0.6 * noise(pos * 800.0); let ex = pos + V.right * 5e-4; let ey = pos + V.up * 5e-4;
    let bx = vec2f(noise(ex * 330.0) + 0.6 * noise(ex * 800.0) - b0, noise(ey * 330.0) + 0.6 * noise(ey * 800.0) - b0) * 1.2; let k = clamp(g + bx, vec2f(-1.6), vec2f(1.6)); nf = normalize(select(vec3f(0, 0, 1), n, water) - V.right * k.x - V.up * k.y);
  }
  let s = Surf(pos, t, d, a, n, wide, nf, misc.g, ip, water, near, misc.r, misc.b, fc.xy); var c: vec3f;
  switch (i32(mode_at(fc.xy))) {
    case 1: { c = view_clay(s); } case 2: { c = view_particles(s); } case 3: { c = view_wetness(s); } case 4: { c = view_mesh(s); } default: { c = view_beauty(s); }
  }
  return vec4f(min(c, vec3f(14)), 1);
}
