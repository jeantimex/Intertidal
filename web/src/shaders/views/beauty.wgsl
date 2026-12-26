// Beauty: wet and dry rock, water, foam and distance haze.
/// Foam colour by thickness: a film takes the colour of the water, a pile scatters light until it is white.
fn foam_tint(k: f32) -> vec3f { return V.foamTint * mix(mix(max(vec3f(0.13, 0.33, 0.37) + V.tint, vec3f(0.03)), vec3f(0.42, 0.57, 0.63) + V.tint * 0.4, step2(0.0, 0.5, k)), vec3f(0.68, 0.73, 0.77), step2(0.4, 1.0, k)); }
fn foam_light(n: vec3f, sh: f32) -> vec3f { return ambient(n) * 0.95 + V.sun * (max(dot(n, V.sunDir) * 1.0 + 0.02, 0.0) * 0.185 * sh); }
fn view_beauty(s: Surf) -> vec3f {
  var c = vec3f(0); let grain = mix(0.55 + 0.75 * s.cell, 1.0, 0.5 * step2(0.4, 1.4, s.wide)); // fine foam is itself made of tiny bubbles, with thin gaps between them
  let pile = (1.0 - exp(-(0.65 * s.dens + 0.7 * s.wide) * 0.26 * grain)) * (0.35 + 0.65 * (1.0 - exp(-s.wide * 0.9))); let a = s.sheet * mix(0.22, 1.0, step2(0.0, 0.62, pile)) * mix(0.25 + 0.75 * step2(0.45, 1.3, s.wide), 1.0, step2(0.0, 0.22, s.cell)); // in thin foam the gaps stay clear, so each speck has an edge
  if (s.water) { if (a < 0.98) { c = shade_water(s.pos, s.n, s.d, s.t, fract(52.98 * fract(dot(s.xy, vec2f(0.0671, 0.00584))))); } }
  else { let dry = textureLoad(tDry, s.ip, 0).rgb; let w = textureLoad(tWet, s.ip, 0); var k = 0.0; if (s.near) { k = step2(0.12, 0.55, vol(s.pos - s.d * 0.008).g + w.a); } c = mix(dry, w.rgb, k); }
  if (s.foam > 0.0) {
    let sh = select(1.0, mix(0.18, 1.0, sun_rock(s.pos + select(vec3f(0, 0, 1), s.n, s.water) * 0.008)), s.near);
    let cav = clamp(0.45 + 0.80 * (hgt(s.ip) - 0.0022) / 0.0060, 0.40, 1.0); c = mix(c, foam_tint(pile) * foam_light(s.ns, sh) * cav * mix(mix(0.62, 0.84, step2(0.3, 1.5, s.wide)), 1.06, s.cell), a);
    if (s.milk > 0.0) { // a bubble: a thin shell, clear in the middle and denser towards the rim. Alone it is nearly invisible, in a crowd the many walls add up to white
      let v = -s.d; let nv = max(dot(s.nf, v), 0.0); let edge = 1.0 - nv; let crowd = step2(0.05, 0.85, 1.0 - exp(-s.wide * 0.8)); let film = clamp(mix(0.03 + 0.10 * s.milk * s.milk + 0.30 * edge * edge * edge, 0.10 + 0.40 * s.milk * s.milk + 0.55 * edge * edge * edge, crowd), 0.0, 0.92);
      let low = step2(-0.35, 0.75, s.nf.z); let k = 0.22 + mix(0.15, 0.40, crowd) * s.milk + 0.38 * crowd; // the foot of a bubble is dark: little light reaches the crease
      c = mix(c * mix(1.0, mix(mix(0.72, 0.40, crowd), 1.0, low), s.dome), foam_tint(k) * foam_light(s.nf, sh) * mix(0.30, 1.0, low), film);
      let inner = pow(max(dot(normalize(s.nf - 1.6 * v * nv), -V.sunDir), 0.0), 6.0); // sunlight focused on the far wall
      c += (sky(reflect(s.d, s.nf)) * (1.3 * schlick(nv, 0.05)) + min(V.sun * (sh * 0.05 * ggx(s.nf, v, V.sunDir, 0.09)), vec3f(4.0)) + V.sun * V.foamTint * vec3f(0.55, 0.8, 0.85) * (0.03 * sh * inner)) * s.dome;
    }
  }
  if (s.water && !inside_box(s.pos.xy)) { c = mix(c, haze(s.d), 1.0 - exp(-max(s.t - 3.0, 0.0) * 0.16)); }
  return c;
}
