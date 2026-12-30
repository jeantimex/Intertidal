/*
 * Second half of packing the bubbles in the foam of the basin: they grow where there is room, and make way for each other.
 *
 * Of two bubbles, the one of higher rank stays and the other gives way. Ranks also decide about size, so the few large ones
 * find their place first, far from each other, and small ones fill the gaps. A bubble never shrinks. It ends by bursting,
 * all at once, here if a stronger one runs into it, and in diffuse.wgsl for other reasons.
 *
 * When:   several times per step of the foam, each time after claim.wgsl.
 * Input:  pits, pitSpots, foamLayers. Output: position and bits of the foam in whitewater.
 */

@group(0) @binding(1) var<storage, read_write> whitewater: array<Whitewater>;
@group(0) @binding(2) var<storage, read> pits: array<vec4f>;
@group(0) @binding(3) var<storage, read> pitSpots: array<u32>;
/// Foam per area on the flat map, 1 = one closed layer.
@group(0) @binding(4) var<storage, read> foamLayers: array<f32>;

/// Width in metres of the wall of fine foam between two bubbles.
const WALL = 0.9e-3;
/// How much further apart bubbles are born than they have to be, in radii of the smaller one, and in addition for whatever
/// it is wider than LONER. This keeps large ones from sitting in heaps.
const SPREAD = 0.8;
const LONER = 1.8e-3;
const LONER_SPREAD = 4.0;
/// How fast bubbles grow, in m/s.
const GROWTH = 0.004;
/// Time in seconds between two attempts of a particle without a bubble.
const PATIENCE = 0.08;

/// Runs per step of the foam.
override RUNS: f32 = 1.0;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) invocation: vec3u) {
  let index = list_index(invocation);
  if (index >= arrayLength(&whitewater)) {
    return;
  }
  let particle = whitewater[index];
  if (particle.life <= 0.0 || (particle.bits & 3u) != 1u) {
    return;
  }
  let id = whitewater_id(particle.bits);
  let random = hash3(i32(id), i32(params.stepIndex), 17);
  let time = params.dt / RUNS;
  let radius = pits[index].w;
  let isNew = radius == 0.0;
  if (isNew && hash1(random) > time / PATIENCE) {
    return;
  }

  let mapCell = min(vec2u(max(particle.position.xy, vec2f(0)) / params.foamMapCell), params.foamMapSize - 1u);
  let layers = foamLayers[mapCell.y * params.foamMapSize.x + mapCell.x];
  let wish = pit_wish(id, layers);
  // A thin film holds no bubbles.
  if (isNew && (wish < SMALLEST_PIT || layers < 0.35)) {
    return;
  }
  let rank = pit_rank(id);
  let grown = max(radius, min(max(radius + GROWTH * time, SMALLEST_PIT), wish));

  // Look at everything that could be near enough.
  let side = vec2i(params.foamMapSize * PIT_SPOTS);
  let cellSize = params.foamMapCell / f32(PIT_SPOTS);
  let centre = vec2i(particle.position.xy / cellSize);
  let apart = WALL + SPREAD * grown + LONER_SPREAD * max(grown - LONER, 0.0);
  let reach = i32(ceil((grown + LARGEST_PIT + apart) / cellSize));
  var canGrow = true;
  var shift = vec2f(0);
  for (var y = max(centre.y - reach, 0); y <= min(centre.y + reach, side.y - 1); y++) {
    for (var x = max(centre.x - reach, 0); x <= min(centre.x + reach, side.x - 1); x++) {
      let spot = pitSpots[y * side.x + x];
      let other = spot & 0x3ffffu;
      if (spot == 0u || other == index) {
        continue;
      }
      let pit = pits[other];
      let offset = particle.position - pit.xyz;
      // Foam on another level, such as a wave above, does not matter.
      if (abs(offset.z) > 0.02) {
        continue;
      }
      let gap = length(offset.xy) - pit.w - radius;
      let otherRank = pit_rank(whitewater_id(whitewater[other].bits));
      if (otherRank > rank || (otherRank == rank && other > index)) {
        if (length(offset.xy) < pit.w + grown + apart) {
          canGrow = false;
        }
        // Run over by a stronger one.
        if (!isNew && gap < -0.45 * min(radius, pit.w)) {
          whitewater[index].bits = whitewater_bits(1u, id, 0.0);
          return;
        }
      }
      if (!isNew && gap < WALL) {
        // Large bubbles hardly move.
        let mass = radius * radius * radius;
        let otherMass = pit.w * pit.w * pit.w;
        let away = offset.xy / max(length(offset.xy), 1e-5);
        shift += away * (WALL - gap) * otherMass / (mass + otherMass);
      }
    }
  }

  if (canGrow && grown > radius) {
    whitewater[index].bits = whitewater_bits(1u, id, pit_root(grown, hash1(random + 1u)));
  }
  // At most a third of a millimetre at a time.
  shift *= 0.6;
  whitewater[index].position += vec3f(shift * min(1.0, 0.33e-3 / max(length(shift), 1e-6)), 0);
}
