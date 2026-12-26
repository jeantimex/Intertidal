/// Radius of a foam particle that is a bubble large enough to see; 0 for the fine foam that most are (needs P).
/// Bit 29 of the id is set for foam born in a coarse patch: many bubbles, mostly tiny and a few big. Elsewhere they are rare and small.
fn dome_radius(id: u32, life: f32) -> f32 {
  let coarse = (id >> 29u) == 1u; let share = select(0.03, 0.30, coarse) * 2.0e6 / f32(P.maxD); let pick = hash1(id ^ 0x5bd1u); if (pick >= share) { return 0.0; }
  let u = pick / share; let u2 = u * u; return P.bubble * select(0.5e-3 + 1.2e-3 * u2, 0.6e-3 + 1.3e-3 * u2 + 1.8e-3 * u2 * u2 * u2 * u2, coarse) * clamp(0.15 + 0.7 * life, 0.0, 1.0);
}
