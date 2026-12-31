/*
 * Birth of whitewater: decides which water particles trap air, and turns that into spray and foam.
 *
 * Whitewater is born where water traps air: near the surface, where streams run into each other or a crest tumbles,
 * the more so the faster it moves (after Ihmsen et al. 2012, "Unified Spray, Foam and Air Bubbles for Particle-Based
 * Fluids"). Water that only slides along a wall counts for little. The air is carried down as bubbles, and the harder
 * the crash, the longer its foam lasts. More foam drifts in from the open sea.
 *
 * When:   every step, after the grid has moved the liquid particles (g2p) and new ones were seeded.
 * Input:  particles, motions, fillLevels and the previous foamLayers. Output: new entries in whitewater, a pool that is used in a circle.
 */

/// All liquid particles.
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
/// Smoothed share of each cell that is filled with water. 0 is air, about 1 is full.
@group(0) @binding(2) var<storage, read> fillLevels: array<f32>;
/// The pool of whitewater particles.
@group(0) @binding(3) var<storage, read_write> whitewater: array<Whitewater>;
/// Number of slots handed out so far. Modulo the pool size it is the next slot to use.
@group(0) @binding(4) var<storage, read_write> whitewaterHead: atomic<u32>;
/// Surface coverage from the previous step, before emission.
@group(0) @binding(5) var<storage, read> foamLayers: array<f32>;
/// Velocities of the liquid particles and their gradients.
@group(0) @binding(6) var<storage, read> motions: array<Motion>;
/// The pool of fine droplets. It is separate, so that more spray never takes slots away from foam.
@group(0) @binding(7) var<storage, read_write> mist: array<Mist>;
/// Bookkeeping of that pool.
@group(0) @binding(8) var<storage, read_write> mistHead: MistHead;

/// Bookkeeping of the pool of fine droplets.
struct MistHead {
  next: atomic<u32>, // slots handed out so far
  live: u32, // droplets in the air (drift.wgsl)
}

/// Create one whitewater particle. `random` is any random number; part of it becomes the particle's id.
/// All foam starts fine. Only compression in packing.wgsl can grow a large cap.
///
/// Slots are handed out in a circle, replacing the oldest. Above the default amount that would thin out foam that is
/// still visible, so then live slots are passed over for a few tries.
fn create_whitewater(position: vec3f, life: f32, velocity: vec3f, kind: u32, random: u32) {
  // Up to 6 tries at twice the default amount; the random part rounds up or down fairly.
  let tries = u32(6.0 * clamp(params.swell.w - 1.0, 0.0, 1.0) + hash1(random));
  var slot = atomicAdd(&whitewaterHead, 1u) % params.maxWhitewater;
  for (var attempt = 0u; attempt < tries && whitewater[slot].life > 0.0; attempt++) {
    slot = atomicAdd(&whitewaterHead, 1u) % params.maxWhitewater;
  }

  whitewater[slot] = Whitewater(position, life, velocity, whitewater_bits(kind, random, 0.0));
}

/// Lace-like foam on the open sea. True with a probability that follows a net of bright threads. `random` is evenly
/// spread from 0 to 1. The threads are where noise crosses zero, at two scales, bent by more noise. shade.wgsl paints
/// the same pattern outside the solver box, so foam continues across its edge.
fn lace(position: vec2f, random: f32) -> bool {
  let p = vec3f(position, params.time * 0.05) * 5.0;
  let bent = p + vec3f(noise(p * 1.3 + 5.0), noise(p * 1.3 + 9.0), 0.0) * 0.7;
  let wideThreads = 1.0 - abs(noise(bent * 1.7) * 2.2);
  let fineThreads = 1.0 - abs(noise(bent * 4.3 + 3.0) * 2.2);

  // The last factor leaves larger areas empty.
  return
    random < smooth_ramp(0.55, 1.0, wideThreads * 0.65 + fineThreads * 0.45) * smooth_ramp(
      -0.05,
      0.35,
      fbm(p * 0.6 + 20.0, 3),
    );
}

/// Leftover foam on calm water: a net of threads around open holes, as foam leaves behind when its film tears, and
/// small islands inside the holes. The result scales the chance of a birth: 0 for none, 1 in a thread. The smaller the
/// `waves` (0 to 1), the fewer places have any.
fn net(position: vec2f, waves: f32) -> f32 {
  let p = vec3f(position, params.time * 0.02);

  // Very broad noise: where foam is common at all. There threads are wide and holes few.
  let plenty = noise(p * 2.6 + 31.0) + 0.5 * noise(p * 6.0 + 3.0);

  // Small islands float in the holes, and a little way beyond the net.
  // Being so small they lose more foam than threads do, so they get more.
  let excess = plenty - mix(0.55, -1.6, waves);
  let gap = thread_gap(position);
  let islands = select(0.0, 5.0 * min(2.0 * island(position, gap), 1.0), excess > -0.75);
  if (excess < 0.0) {
    return islands;
  }

  // The middle of a hole stays clear. Threads swell and thin out along their way.
  let width = clamp(0.20 + 0.16 * plenty + 0.16 * noise(p * 23.0 + 17.0), 0.05, 0.40);
  return max(islands, 1.0 - smooth_ramp(0.55 * width, width, gap));
}

/// Births per second and water particle where the water tumbles most.
const BIRTH_RATE = 75.0;

/// Births per second and water particle in the net of old foam on water with low waves.
override NET_RATE: f32 = 28.0;

/// How long that foam lives, relative to PIC / APIC. Old foam needs time to gather, and with SPH all foam ages faster.
override NET_LIFE: f32 = 1.0;

/// Makes up for solvers whose velocity gradients come out smoother than those of PIC / APIC.
override CHURN_GAIN: f32 = 1.0;

/// Calibrate crest detection separately from impacts. On SPH, discard
/// low-level motion so that quiet water does not leave scattered specks.
override COVE_APIC: bool = false;
override CREST_GAIN: f32 = 1.0;
override CREST_THRESHOLD: f32 = 0.0;

/// Foam that gathers in threads (cohere.wgsl). Breaking crests then turn white at once.
override FILAMENTS: bool = false;

/// Let one liquid particle give birth to whitewater, if it traps air.
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) invocation: vec3u) {
  let index = list_index(invocation);
  if (index >= params.maxParticles) {
    return;
  }

  let particle = particles[index];
  if (particle.position.x <= 0.0) {
    return;
  }

  // Water jammed against a wall shears hard, but its foam would leave the domain at once and only use up slots.
  if (any(particle.position < vec3f(4.0 * params.dx)) || any(particle.position > DOMAIN - 4.0 * params.dx)) {
    return;
  }

  // --- Only near the surface ---

  // Deep inside there is no air to trap. In a nearly empty cell there is no water to trap it.
  let cell = vec3u(particle.position * params.invDx);
  let cellIndex = cell_index(cell);
  let fill = fillLevels[cellIndex];
  if (fill < 0.06 || fill > 0.93) {
    return;
  }

  // There must be open air two cells above or to one of the four sides.
  let strides = cell_strides();
  if
    (min(
      fillLevels[cellIndex + 2u],
      min(
        min(fillLevels[cellIndex + 2u * strides.x], fillLevels[cellIndex - 2u * strides.x]),
        min(fillLevels[cellIndex + 2u * strides.y], fillLevels[cellIndex - 2u * strides.y]),
      ),
    ) > 0.40)
  {
    return;
  }

  // --- Chance ---

  // Random numbers for this particle and step: r.x for chance, r.y for patterns, r.z for life.
  let motion = motions[index];
  let random = hash3(i32(index), i32(params.stepIndex), 17);
  let r = vec4f(hash1(random), hash1(random + 1u), hash1(random + 2u), hash1(random + 3u));
  let edge = wave_band(particle.position.xy);

  // Rates below are per water particle. This factor keeps the amount of foam per area the same at every quality
  // level: more slots mean more whitewater in total, more water particles mean less from each.
  let perParticle = f32(params.maxWhitewater) / 1.0e6 * 1.3e6 / params.usualParticles;

  // Foam is what waves leave behind: a sea without waves brings none in, and has none left over.
  let waves = smooth_ramp(0.0, 0.6, 1.0 - params.calm);

  // --- Foam from the open sea ---

  // In the band where waves are fed in, foam arrives in a lace pattern that drifts with the waves at 0.45 m/s.
  // Nothing else is born here, because the water is forced and its motion says nothing about trapped air.
  if (edge > 0.05) {
    if (FILAMENTS) {
      if
        (edge < 0.8
          && r.x < 20.0 * waves * params.dt * perParticle * params.swell.w * params.seaFoam
          && r.y < sea_threads(particle.position.xy))
      {
        create_whitewater(particle.position, 3.0 + 6.0 * r.z, motion.velocity, 1u, random);
      }
      return;
    }
    if
      (edge < 0.7
        && r.x < 14.0 * waves * params.dt * perParticle * params.swell.w * params.seaFoam
        && lace(particle.position.xy - WAVE_DIRECTION * 0.45 * params.time, r.y))
    {
      create_whitewater(particle.position, 0.4 + 2.6 * r.z, motion.velocity, 1u, random);
    }
    return;
  }

  // Water with low waves keeps a slowly changing net of old foam, long-lived and independent of how the water moves.
  if
    (!COVE_FOAM
      && params.calm > 0.0
      && fill < 0.6
      && particle.position.z < SEA_LEVEL + mix(1.0, 0.05, params.calmShare) // not from puddles on the rock
      && r.x < NET_RATE
        * smooth_ramp(0.0, 0.1, waves)
        * params.calm
        * params.dt
        * perParticle
        * params.swell.w
        * params.seaFoam
        * net(particle.position.xy, waves))
  {
    // Born anywhere within a cell or so: still water can stand in rows, above all with SPH, and foam must not show them.
    let aside = vec2f(hash1(random + 4u), hash1(random + 5u)) * 2.4 - 1.2;
    create_whitewater(
      particle.position + vec3f(aside * params.dx, 0.0),
      NET_LIFE * (4.0 + 6.0 * r.z),
      motion.velocity,
      1u,
      random,
    );
  }

  // --- Trapped air ---

  // Split the velocity gradient (1/s) into parts. Squeezing means that water runs into water, along one axis at a
  // time. Shear is the symmetric rest, spin the antisymmetric part. Squeezing counts in full, shear and spin for
  // less.
  let squeeze = min(vec3f(motion.vxDx, motion.vyDxy.y, motion.vzDyz.y), vec3f(0));
  let shear = vec3f(motion.vxDyz.x + motion.vyDxy.x, motion.vxDyz.y + motion.vzDx, motion.vyDz + motion.vzDyz.x) * 0.5;
  let spin = vec3f(motion.vxDyz.x - motion.vyDxy.x, motion.vxDyz.y - motion.vzDx, motion.vyDz - motion.vzDyz.x) * 0.5;

  // Velocity difference across 0.42 of a cell, m/s. A finer grid sees steeper gradients over shorter distances; the
  // last factor evens that out, relative to the 12 mm cells of the Medium level. Weights were tuned by eye.
  let trapping =
    0.42
      * params.dx
      * sqrt(2.6 * dot(squeeze, squeeze) + 0.8 * dot(shear, shear) + 0.5 * dot(spin, spin))
      * sqrt(0.012 / params.dx);
  let speed = length(motion.velocity);

  // How fast the water spins, 1/s, on the scale of the 12 mm cells of the Medium level. Air is folded in where water
  // tumbles: none below 30 per second, the most at 100.
  let toMedium = sqrt(params.dx / 0.012);
  let vorticity = 2.0 * length(spin) * toMedium;

  // Water that slams into rock or other water traps air as well, and at once: it is squeezed first and tumbles only
  // later. Without this, the first waves would hit the rock and leave no foam.
  let slam = 3.5 * length(squeeze) * toMedium;
  // On a calm sea the particles still jostle a little, but no air gets in.
  let quiet = params.calmShare * smooth_ramp(0.3, 0.0, params.swell.z);
  let churn = CHURN_GAIN * max(vorticity, slam) * (1.0 - quiet);

  // A folding crest can leave a film without throwing spray. The previous
  // step's density limits replenishment where the surface is already covered.
  if (COVE_FOAM && fill < 0.60 && waves > 0.0) {
    let at = vec2u(particle.position.xy / params.foamMapCell);
    let layers = foamLayers[at.y * params.foamMapSize.x + at.x];
    // On finer Cove APIC grids the smoother crests trap less air. Restore the thin film
    // there while leaving the layer limit and spray threshold unchanged.
    let gain = select(CREST_GAIN, mix(3.5, CREST_GAIN, smooth_ramp(0.012, 0.018, params.dx)), COVE_APIC);
    let agitation =
      smooth_ramp(1.5, 12.0, gain * churn / params.shearLimit) * smooth_ramp(
        0.055,
        0.35,
        gain * speed / params.speedLimit,
      );
    let source = max(0.0, agitation - CREST_THRESHOLD) / (1.0 - CREST_THRESHOLD);
    let rate = select(34.0, mix(54.0, 34.0, smooth_ramp(0.012, 0.0145, params.dx)), COVE_APIC);
    // A coarse surface cell covers more water and keeps its crest active longer.
    // Reduce just this continuous source, leaving impact foam and spray intact.
    let spacing = min(1.0, 0.012 / params.dx);
    // SPH rejects weak crests and coarse APIC grids damp them, so both need less correction.
    let correction = select(spacing, sqrt(spacing), COVE_APIC);
    let crestRate = rate * spacing * select(correction, mix(spacing, 1.0, 0.72), CREST_THRESHOLD > 0.0);
    let birth = crestRate * source * (1.0 - smooth_ramp(0.65, 2.1, layers));
    if (r.x < birth * waves * params.dt * perParticle * params.swell.w * params.seaFoam) {
      create_whitewater(particle.position, 0.75 + 4.2 * r.z, motion.velocity, 1u, random);
    }
  }

  // The lip of a breaker and the water it lands on: fast, and thin or tumbling. The more foam there is, the less is added.
  if (FILAMENTS && fill < 0.75 && waves > 0.0) {
    let at = vec2u(particle.position.xy / params.foamMapCell);
    let layers = foamLayers[at.y * params.foamMapSize.x + at.x];
    let breaking = smooth_ramp(10.0, 45.0, churn) * smooth_ramp(0.7, 1.5, speed);
    if
      (r.y < 60.0 * breaking * (1.0 - smooth_ramp(2.0, 5.0, layers)) * waves * params.dt * perParticle * params.swell.w)
    {
      create_whitewater(particle.position, 1.0 + 5.0 * r.z, motion.velocity, 1u, random ^ 0x5bd1u);
    }
  }

  // A sea that merely sways also spins and squeezes a little along the rock, but its surface stays whole. It moves at
  // no more than 0.2 m/s.
  let rate =
    BIRTH_RATE
      * perParticle
      * params.swell.w
      * clamp((churn / params.shearLimit - 30.0) / 70.0, 0.0, 1.0)
      * smooth_ramp(0.5 * params.speedLimit, 1.0 * params.speedLimit, speed);

  // How hard the crash is, 0 to 1. It decides how deep air is carried and how long its foam lasts.
  let force = smooth_ramp(0.10 * params.shearLimit, 0.60 * params.shearLimit, trapping) * smooth_ramp(0.3, 2.0, speed);

  // --- Fine spray ---

  // Thin, fast water that is torn apart also turns to drizzle and mist. This comes on top of everything below: the
  // panel's amount of spray changes how much of it there is, and never how much foam.
  if (fill < 0.36 && speed > 0.8) {
    let mistRate =
      900.0
        * 1.3e6
        / params.usualParticles
        * params.sprayShare
        * smooth_ramp(0.10 * params.shearLimit, 0.50 * params.shearLimit, trapping)
        * smooth_ramp(0.8, 2.4, speed);
    var droplets = i32(mistRate * params.dt + r.w);
    while (droplets > 0) {
      let id = hash3(i32(random), droplets, 29);
      let scatter = vec3f(hash1(id), hash1(id + 1u), hash1(id + 2u)) * 2.0 - 1.0;

      // Take the next free slot, so that mist already in the air does not vanish. After a few tries give up.
      var slot = atomicAdd(&mistHead.next, 1u) % arrayLength(&mist);
      for (var attempt = 0; attempt < 6 && mist[slot].life > 0.0; attempt++) {
        slot = atomicAdd(&mistHead.next, 1u) % arrayLength(&mist);
      }
      if (mist[slot].life > 0.0) {
        break;
      }

      // It leaves with the speed of the water, scattered to all sides.
      mist[slot] =
        Mist(
          particle.position + scatter.zxy * 0.6 * params.dx,
          droplet_lifetime(id),
          motion.velocity * (0.8 + 0.5 * hash1(id + 3u)) + scatter * 0.28 * speed,
          id,
        );
      droplets--;
    }
  }

  // Whole number of births in this step. Adding a random fraction before rounding down keeps the average exact.
  var remaining = i32(rate * params.dt + r.x);
  while (remaining > 0) {
    let birthRandom = hash3(i32(random), remaining, 3);
    let e = vec3f(hash1(birthRandom), hash1(birthRandom + 1u), hash1(birthRandom + 2u));
    let jitter = e * 2.0 - 1.0;
    let choice = hash1(birthRandom + 3u);

    if (fill < 0.36 && speed > 0.9 && choice < 0.46) {
      // Thin, fast water throws large drops: up to a quarter faster than the water, with some scatter to all sides.
      // With little or no spray set in the panel some are left out, but they do not become foam instead.
      if (choice < 0.46 * params.sprayShare) {
        create_whitewater(
          particle.position + jitter * 0.35 * params.dx,
          3.0,
          motion.velocity * (1.0 + 0.25 * e.x) + jitter.yzx * 0.22 * speed,
          0u,
          birthRandom,
        );
      }
    } else {
      // Everything else starts as foam. A hard crash places it up to 6 cm deep, most of it much less, where
      // diffuse.wgsl turns it into bubbles. It lives for up to 9 s, any length being as likely as another.
      create_whitewater(
        particle.position + jitter * 0.35 * params.dx - vec3f(0, 0, 0.06 * force * e.z * e.z * e.z),
        mix(mix(0.2, 1.7, clamp((vorticity - 6.0) / 29.0, 0.0, 1.0)), 9.0, e.y),
        motion.velocity,
        1u,
        birthRandom,
      );
    }
    remaining--;
  }
}
