// Beauty: wet and dry rock, water, foam and distance haze.
fn view_beauty(s: Surf) -> vec3f {
  var c = vec3f(0); let a = s.foam;
  if (s.water) { if (a < 0.99) { c = shade_water(s.pos, s.n, s.d, s.t, fract(52.98 * fract(dot(s.xy, vec2f(0.0671, 0.00584))))); } }
  else { let dry = textureLoad(tDry, s.ip, 0).rgb; let w = textureLoad(tWet, s.ip, 0); var k = 0.0; if (s.near) { k = step2(0.12, 0.55, vol(s.pos - s.d * 0.008).g + w.a); } c = mix(dry, w.rgb, k); }
  if (a > 0.0) {
    let sh = select(1.0, mix(0.18, 1.0, sun_rock(s.pos + select(vec3f(0, 0, 1), s.n, s.water) * 0.008)), s.near); let thick = 1.0 - exp(-s.wide * 0.7); let cav = clamp(0.50 + 0.75 * (hgt(s.ip) - 0.0025) / 0.0060, 0.42, 1.0);
    let foam = mix(vec3f(0.40, 0.56, 0.62), vec3f(0.76, 0.81, 0.86), thick) * (ambient(s.nf) * (0.95 * cav) + SUN * (max(dot(s.nf, SUN_DIR) * 0.9 + 0.1, 0.0) * 0.200 * sh)); c = mix(c, foam, a * (0.80 + 0.2 * thick));
  }
  if (s.water && !inside_box(s.pos.xy)) { c = mix(c, haze(s.d), 1.0 - exp(-max(s.t - 3.0, 0.0) * 0.16)); }
  return c;
}
