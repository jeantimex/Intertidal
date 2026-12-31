/*
 * Moves whitewater and lets it age. This is where spray, foam and bubbles behave differently, and turn into each
 * other.
 *
 * When:   every step, after the foam map and its potential are ready (scatter, raft, cohere).
 * Input:  the grid's velocity and fill, the rock, the foam map, the visible bubbles and the density of bubbles.
 * Output: whitewater, updated in place.
 *
 * The kind is decided anew each time from how much water is around the particle:
 *   air (0, spray):       falls under gravity and is slowed by the air
 *   surface (1, foam):    drifts with the water, stays on the surface, spreads, holds together and slowly dies
 *   under water (2, bubble): is carried along and rises
 * Helpers from gather.wgsl: sample_velocity, sample_solid, solid_normal.
 */

override FLIGHT_RATE: f32 = 1.0;

/// All whitewater particles.
@group(0) @binding(1) var<storage, read_write> whitewater: array<Whitewater>;
/// Velocity on the faces of the grid cells, m/s; w holds validity bits (see gather.wgsl).
@group(0) @binding(2) var<storage, read> gridVelocity: array<vec4f>;
/// Distance to the rock at the grid nodes, metres; negative inside it.
@group(0) @binding(3) var<storage, read> solidDistance: array<f32>;
/// Smoothed share of each cell that is filled with water. 0 is air, about 1 is full.
@group(0) @binding(4) var<storage, read> fillLevels: array<f32>;
/// Foam per area on the flat map, 1 = one closed layer (raft.wgsl).
@group(0) @binding(5) var<storage, read> foamLayers: array<f32>;
/// x: sliding potential (cohere.wgsl). y: surrounding foam thickness.
@group(0) @binding(6) var<storage, read> foamPotential: array<vec2f>;
/// Foam per map cell, then bubbles per volume cell (scatter.wgsl).
@group(0) @binding(8) var<storage, read> whitewaterCounts: array<u32>;

override COVE_FOAM: bool = false;

/// How fast foam ages compared to the life it was born with: scattered, in a raft, and what each layer on top of the
/// first adds.
override THIN_AGEING: f32 = 1.9;

override RAFT_AGEING: f32 = 0.95;

override PILE_AGEING: f32 = 1.8;

/// Foam keeps up to this many cells away from steep rock, each speck its own distance. With 0 all specks that drift into
/// a wall end up exactly on it, at the same height, and draw a thin white line along the water's edge. That only shows
/// where the water is calm, as with SPH or low waves; otherwise eddies wash it away.
override WALL_ROOM: f32 = 0.0;

/// Bubbles per cubic centimetre around a point, on the scale of volume.wgsl: the same at every quality level.
fn bubble_crowd(position: vec3f) -> f32 {
  let cell = min(vec3u(max(position, vec3f(0)) * params.invDx * 0.5), params.volumeSize - 1u);
  let foamCells = params.foamMapSize.x * params.foamMapSize.y;
  let count = whitewaterCounts[foamCells + (cell.y * params.volumeSize.x + cell.x) * params.volumeSize.z + cell.z];

  // Edge of a volume cell in centimetres: 2 dx.
  let edge = params.dx * 200.0;
  return f32(count) / (edge * edge * edge) * 1.6e6 / f32(params.maxWhitewater);
}

/// How the water is torn about at a position, both in 1/s. x: how fast it is stretched and sheared, the size of the
/// symmetric part of its velocity gradient. y: its vorticity, which is how fast it spins.
fn flow_unrest(position: vec3f) -> vec2f {
  var gradient: array<vec3f, 3>;
  for (var axis = 0u; axis < 3u; axis++) {
    gradient[axis] = sample_face_velocity(position, axis).xyz;
  }
  let stretch = vec3f(gradient[0].x, gradient[1].y, gradient[2].z);
  let upper = vec3f(gradient[0].y, gradient[0].z, gradient[1].z);
  let lower = vec3f(gradient[1].x, gradient[2].x, gradient[2].y);
  let shear = (upper + lower) * 0.5;
  return vec2f(sqrt(dot(stretch, stretch) + 2.0 * dot(shear, shear)), length(upper - lower));
}

/// Fill level at any point, interpolated between the eight nearest cell centres.
fn sample_fill(position: vec3f) -> f32 {
  // Minus one half, because values belong to cell centres.
  let spot = grid_spot(position * params.invDx - 0.5);
  let strides = cell_strides();
  let columns = spot.index + vec4u(0u, strides.x, strides.y, strides.y + strides.x);
  return
    trilinear(
      vec4f(fillLevels[columns.x], fillLevels[columns.y], fillLevels[columns.z], fillLevels[columns.w]),
      vec4f(
        fillLevels[columns.x + 1u],
        fillLevels[columns.y + 1u],
        fillLevels[columns.z + 1u],
        fillLevels[columns.w + 1u],
      ),
      spot.fraction,
    );
}

/// Which way foam slides at a point of the map: against the slope of the potential, in m/s.
///
/// The nine nearest cells are blended with quadratic B-splines, whose slope is continuous. With plain linear
/// interpolation it would jump from cell to cell, and foam would come to rest along the lines of the map, with its
/// holes in rows and columns.
fn slide_at(position: vec2f) -> vec2f {
  let mapPosition = clamp(position / params.foamMapCell, vec2f(1), vec2f(params.foamMapSize) - 1.01);
  let cell = vec2i(mapPosition);
  let f = mapPosition - vec2f(cell) - 0.5; // from the middle of the cell, -0.5 to 0.5
  let weights = array(0.5 * (0.5 - f) * (0.5 - f), 0.75 - f * f, 0.5 * (0.5 + f) * (0.5 + f));
  let slopes = array(f - 0.5, -2.0 * f, f + 0.5);

  var slope = vec2f(0);
  for (var i = 0; i < 9; i++) {
    let offset = vec2i(i % 3, i / 3);
    let other = cell + offset - 1;
    let potential = foamPotential[other.y * i32(params.foamMapSize.x) + other.x].x;
    slope += potential * vec2f(slopes[offset.x].x * weights[offset.y].y, weights[offset.x].x * slopes[offset.y].y);
  }
  return -slope / params.foamMapCell;
}

/// Foam that gathers in threads, see cohere.wgsl.
override FILAMENTS: bool = false;

/// How hard foam is drawn onto the nearest thread, m²/s.
const THREAD_PULL = 1.0e-3;

/// Velocity that draws foam onto threads, m/s.
///
/// Pulling every speck towards the most foam would shrink a patch to a round blob and break a line into beads. So specks
/// only move across the ridges of the foam map, never along them: along the direction in which the map curves down most
/// (the "subspace constrained mean shift" of Ozertem and Erdogmus 2011). Patches then narrow into lines, and lines stay.
fn thread_pull(position: vec2f) -> vec2f {
  let mapPosition = clamp(position / params.foamMapCell, vec2f(1), vec2f(params.foamMapSize) - 1.01);
  let cell = vec2i(mapPosition);
  let f = mapPosition - vec2f(cell) - 0.5;
  let weights = array(0.5 * (0.5 - f) * (0.5 - f), 0.75 - f * f, 0.5 * (0.5 + f) * (0.5 + f));
  let slopes = array(f - 0.5, -2.0 * f, f + 0.5);
  let bends = array(1.0, -2.0, 1.0);

  // Slope and curvature of the logarithm of the amount of foam.
  var slope = vec2f(0);
  var curve = vec3f(0); // xx, yy, xy
  for (var i = 0; i < 9; i++) {
    let o = vec2i(i % 3, i / 3);
    let other = cell + o - 1;
    let amount = -foamPotential[other.y * i32(params.foamMapSize.x) + other.x].x;
    slope += amount * vec2f(slopes[o.x].x * weights[o.y].y, weights[o.x].x * slopes[o.y].y);
    curve += amount * vec3f(bends[o.x] * weights[o.y].y, weights[o.x].x * bends[o.y], slopes[o.x].x * slopes[o.y].y);
  }

  // Direction of the lowest curvature: an eigenvector of the 2 x 2 matrix, found from the angle that makes it diagonal.
  let angle = 0.5 * atan2(2.0 * curve.z, curve.x - curve.y + 1e-9) + 1.5707963;
  let across = vec2f(cos(angle), sin(angle));
  return across * dot(across, slope) * (THREAD_PULL / params.foamMapCell);
}

/// Small eddies the grid cannot resolve: a flow made from noise that only turns and never gathers or thins out foam.
/// It is the curl of a noise field, (dn/dy, -dn/dx), which has no divergence by construction (Bridson et al. 2007).
/// `frequency` is in 1/m, `phase` moves through the noise and makes the eddies change with time.
fn swirl(position: vec3f, frequency: f32, phase: f32) -> vec2f {
  let p = vec3f(position.xy * frequency, phase);
  let n = noise(p);
  return vec2f(noise(p + vec3f(0, 0.08, 0)) - n, n - noise(p + vec3f(0.08, 0, 0))) / 0.08;
}

/// Advance one whitewater particle by one step.
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) invocation: vec3u) {
  let index = list_index(invocation);
  if (index >= params.maxWhitewater) {
    return;
  }

  var particle = whitewater[index];
  if (particle.life <= 0.0) {
    return;
  }

  // Foam and bubbles feel the slow forces every other step, one half of them at a time; in between they drift with
  // the water. Blocks of 256 take turns, so a whole workgroup is either cheap or not.
  if ((particle.bits & 3u) != 0u && (((index >> 8u) ^ params.stepIndex) & 1u) == 1u) {
    whitewater[index].position = particle.position + particle.velocity * params.dt;
    return;
  }

  // Ageing and slow forces therefore cover two steps at once.
  let longDt = 2.0 * params.dt;
  let previousKind = particle.bits & 3u;
  var id = whitewater_id(particle.bits);
  var root = 0.0;
  let fill = sample_fill(particle.position);
  let dt = params.dt;

  // --- Which kind is it now? ---

  // Under water: a full cell, or a fairly full one with water two cells above as well.
  let buried = fill >= 0.80 || (fill > 0.55 && sample_fill(particle.position + vec3f(0, 0, 2.0 * params.dx)) > 0.6);

  // In the air: almost no water around. Foam riding just above the surface is still foam, so what was not spray
  // before must also have nothing below it.
  let airborne =
    fill < 0.10 && (previousKind == 0u || (fill < 0.05 && sample_fill(
      particle.position - vec3f(0, 0, 1.4 * params.dx),
    ) < 0.05));

  let kind = select(select(1u, 2u, buried), 0u, airborne);

  if (kind == 0u) {
    // --- Spray: a free flight ---

    // Air drag, linear in the speed. The random factor stands for drop size: fine drops are slowed more than large
    // ones.
    let flightDt = dt * FLIGHT_RATE;
    particle.velocity *= 1.0 - (0.9 / (0.35 + hash1(id))) * flightDt * 0.6 * params.sprayDrag;
    particle.velocity.z -= 9.81 * flightDt;
    particle.position += particle.velocity * flightDt;

    // Spray ages slowly, since it usually lands long before. Foam that was torn off lives for a short while only.
    particle.life -= flightDt * 0.3;
    if (previousKind != 0u) {
      particle.life = min(particle.life, 1.0);
    }
  } else if (kind == 1u) {
    // --- Foam: drifts on the surface ---

    // Foam that big waves have left high on the rocks dries up once the sea is calm.
    particle.life -= longDt * params.calmShare * smooth_ramp(0.03, 0.06, abs(particle.position.z - SEA_LEVEL));

    // The flow between the grid's samples is only interpolated, and it gathers foam along the lines of the grid. Each
    // speck therefore reads it at its own fixed offset of up to half a cell, which blurs those rows and columns away.
    // Fixed, because an offset that changes would make the foam tremble.
    let offset =
      vec2f(hash1(id ^ 0x51f3u), hash1(id ^ 0xa86du)) * select(1.0, 0.3, FILAMENTS) - select(0.5, 0.15, FILAMENTS);
    var flow = sample_velocity(particle.position + vec3f(offset * params.dx, 0.0), particle.velocity);
    // On a calm sea the water under the foam still jostles. Foam follows only what lasts longer than half a second.
    if (previousKind == 1u) {
      flow = vec3f(mix(flow.xy, particle.velocity.xy, params.calmShare * exp(-longDt / 0.5)), flow.z);
      // Without waves nothing carries it any more.
      flow = vec3f(flow.xy * mix(1.0, smooth_ramp(0.0, 0.05, params.swell.z), params.calmShare), flow.z);
    }

    // Spray that has just landed leaves only a brief speck of foam.
    if (previousKind == 0u) {
      particle.life = min(particle.life, 0.35);
    }

    // Slope of the fill level by central differences. It points into the water.
    let probe = vec2f(0.7 * params.dx, 0);
    let fillGradient =
      vec3f(
        sample_fill(particle.position + probe.xyy) - sample_fill(particle.position - probe.xyy),
        sample_fill(particle.position + probe.yxy) - sample_fill(particle.position - probe.yxy),
        sample_fill(particle.position + probe.yyx) - sample_fill(particle.position - probe.yyx),
      ) / (1.4 * params.dx);
    let gradientLength = length(fillGradient);

    // How violently is the water torn about here? Measured by how fast neighbouring water moves apart or slides past,
    // in 1/s, and by its speed. In foam this strain is about 1 to 3 on a calm sea and 10 to 40 in breaking waves. A
    // finer grid sees steeper gradients, which the square root evens out relative to the 12 mm cells of Medium.
    let tearing = flow_unrest(particle.position) * sqrt(params.dx / 0.012);
    let unrest = smooth_ramp(7.0, 24.0, max(tearing.x, 15.0 * length(flow)));

    // `drift` collects the water's velocity and all slow forces, as a velocity.
    var drift = flow;

    // Keep it on the surface, where the fill level is 0.45. (0.45 - fill) / slope is the distance to go. Where the
    // slope is small there is no clear surface to hold on to.
    if (gradientLength > 6.0) {
      // On level water only the height is corrected: the ripple of the fill level from cell to cell would otherwise
      // push foam sideways, again into rows.
      let level = smooth_ramp(0.5, 0.85, abs(fillGradient.z) / gradientLength);
      drift +=
        fillGradient
          * vec3f(vec2f(1.0 - level), 1.0)
          / gradientLength
          * clamp((0.45 - fill) / gradientLength, -0.6 * params.dx, 0.6 * params.dx)
          * min(12.0, 1.0 / longDt);
    }

    // Keep a little residual swirl in a retreating wave, even after the resolved
    // spin subsides. It stretches the edges of fragments without gathering them.
    let residual = select(0.014, 0.011, COVE_FOAM) * (1.0 - params.calm);
    var eddySpeed = max(residual, 0.012 * clamp((tearing.y - 6.0) / 29.0, 0.0, 1.0));

    // Slide down the slope of the foam potential: away from crowds, towards foam nearby.
    let jitter = vec2f(hash1(id ^ (params.stepIndex * 31u)), hash1(id ^ (params.stepIndex * 57u))) * 2.0 - 1.0;
    var push = slide_at(particle.position.xy);

    // 0 for a lonely speck, 1 inside a raft of foam, which moves as a whole and shields its bubbles.
    let mapCell = min(vec2u(max(particle.position.xy, vec2f(0)) / params.foamMapCell), params.foamMapSize - 1u);
    let index = mapCell.y * params.foamMapSize.x + mapCell.x;
    let layers = foamLayers[index];
    let held = smooth_ramp(0.10, 0.9, layers);
    {
      // Bubbles grow in packing.wgsl. Here they burst: sooner in churning water, and sooner without other foam to hold them.
      // What is left is a speck like any other.
      root = cap_root(particle.bits) + 0.5 / 63.0;
      let strain = 1.5 * unrest * unrest + 5.0 * (1.0 - smooth_ramp(0.10, 0.34, layers));
      if (hash1(id ^ (params.stepIndex * 7919u)) < strain * longDt) {
        id = hash3(i32(id), i32(params.stepIndex), 41) & 0xffffffu;
        root = 0.0;
      }
    }

    if (FILAMENTS) {
      // Fresh foam is a white mass. As it thins out it parts into threads, which the eddies then curl.
      push = thread_pull(particle.position.xy) * mix(1.0, 0.35, smooth_ramp(2.0, 6.0, layers));
      eddySpeed = (1.0 - params.calm) * mix(0.030, 0.075, unrest);
    }

    // Shearing water can stretch a patch before it gathers again.
    if (COVE_FOAM) {
      push *= 1.0 - 0.7 * unrest;
    }

    // At most 0.32 m/s.
    push *= 0.32 / max(length(push), 0.32);

    // Eddies of two sizes, about 4 cm and 1.6 cm. To save time each particle feels only one of them at a time, taking
    // turns, and that one is made stronger to make up for it.
    var curl = vec2f(0);
    // Specks of one thread must all feel the same, or it would fray.
    if ((((params.stepIndex >> 1u) ^ select(id, 0u, FILAMENTS)) & 1u) == 0u) {
      curl = swirl(particle.position, select(24.0, 11.0, FILAMENTS), params.time * select(1.6, 0.8, FILAMENTS)) * 2.0;
    } else {
      curl =
        swirl(particle.position + 3.0, select(62.0, 30.0, FILAMENTS), params.time * select(3.0, 1.3, FILAMENTS)) * 1.5;
    }

    // Eddies, potential and a random walk. The square root makes the walk independent of the time step: its variance
    // grows by about 5e-6 m² per second and axis. Inside a raft eddies and walk are weaker.
    drift +=
      vec3f(
        curl * (eddySpeed * params.foamSpread * (1.0 - select(0.6, 0.0, FILAMENTS) * held))
          + push
          + jitter
            * 1.7
            * sqrt(select(5.0e-6, 5.0e-7, FILAMENTS) / longDt)
            * (1.0 - select(0.9, 0.0, FILAMENTS) * held),
        0.0,
      );

    if (COVE_FOAM) {
      // Carry the full drift through the intervening step. Applying both
      // steps of lateral motion at once makes caps lurch every other frame.
      if (previousKind == 1u) {
        let coupling = smooth_ramp(0.08, 0.40, fill);
        // Large caps average lateral impulses over a longer interval.
        // Keep their vertical response fast enough to follow the surface.
        let rate = mix(14.0, 70.0, coupling);
        let inertia = smooth_ramp(0.12, 0.60, cap_root(particle.bits));
        let lateral = rate * mix(1.0, 0.42, inertia);
        drift = mix(drift, particle.velocity, exp(-longDt * vec3f(lateral, lateral, rate)));
      }
      particle.velocity = drift;
      particle.position += drift * dt;
    } else {
      particle.velocity = flow;
      particle.position += flow * dt + (drift - flow) * longDt;
    }

    // Foam only dies at the surface: a raft drains slowly, a thin film tears. Foam on top of foam goes first, which
    // leaves about one layer of bubbles that light gets through. The numbers are how much life is used up per second.
    var ageing = mix(THIN_AGEING, RAFT_AGEING, held) + PILE_AGEING * (1.0 - 0.8 * params.calm) * max(layers - 1.0, 0.0);
    if (COVE_FOAM) {
      let surface = 1.0 - smooth_ramp(0.12, 0.42, abs(fill - 0.45));
      // A small clump can be dense locally but lacks the shelter of a larger raft.
      let shelter = smooth_ramp(0.06, 0.31, foamPotential[index].y);
      // Cap the extra drainage of thin strands near a raft. SPH already
      // drains slowly, so it needs almost no further protection.
      ageing -= max(THIN_AGEING - 1.15, 0.0) * shelter * (1.0 - held);
      ageing *= mix(2.4, 1.0, shelter);
      ageing *= mix(1.25, 0.78, surface * smooth_ramp(0.10, 0.65, layers));
    }
    particle.life -= longDt / params.foamLife * ageing;
  } else {
    // --- Bubble: carried along and rising ---

    // Big bubbles rise fast, fine ones linger as a milky cloud: 0.06 to 0.38 m/s. Few die before they surface.
    particle.velocity =
      sample_velocity(particle.position, particle.velocity) + vec3f(
        0,
        0,
        (0.06 + 0.32 * pow(hash1(id), 2.0)) * params.bubbleRise,
      );

    // Next to rock, slide along it. The grid's velocity can point into the wall there, and the push out of the rock
    // below would then hold bubbles in place: thousands of them used to pile up in single points, which showed as
    // glowing squares in the water.
    if (sample_solid(particle.position) < params.dx) {
      let away = solid_normal(particle.position);
      particle.velocity -= away * min(dot(particle.velocity, away), 0.0);
    }
    particle.position += particle.velocity * dt;

    // Bubbles need room. In a dense cloud they knock each other about, which spreads the cloud: a random walk that
    // gets stronger with the crowd, up to a diffusion of 20 cm² per second.
    let crowd = bubble_crowd(particle.position);
    let random = hash3(i32(id), i32(params.stepIndex), 5);
    let jitter = vec3f(hash1(random), hash1(random + 1u), hash1(random + 2u)) * 2.0 - 1.0;
    particle.position += jitter * 1.7 * sqrt(2.0 * 0.002 * smooth_ramp(3.0, 40.0, crowd) * longDt);

    particle.life -= longDt * 0.12 / params.bubbleLife;
  }

  // --- Rock and walls ---

  // Spray that hits rock is gone. Foam and bubbles are pushed back out, by at most one cell.
  let rockDistance = sample_solid(particle.position);
  if (rockDistance < 0.0) {
    if (kind == 0u) {
      particle.life = -1.0;
    } else {
      particle.position += solid_normal(particle.position) * min(-rockDistance, params.dx);
    }
  }

  // Spread foam out next to steep rock. Flat rock is left out, or foam on a thin sheet of water would be lifted off it.
  let wallRoom = max(WALL_ROOM, 1.5 * params.calm) * params.dx;
  if (kind == 1u && rockDistance < wallRoom) {
    let away = solid_normal(particle.position);
    let room = wallRoom * hash1(id ^ 0x93a7u) * (1.0 - smooth_ramp(0.4, 0.8, away.z));
    particle.position += vec3f(away.xy, 0.0) * clamp(room - max(rockDistance, 0.0), 0.0, 0.25 * params.dx);
  }

  // Whatever leaves the solver box dies.
  if (any(particle.position < vec3f(1.5 * params.dx)) || any(particle.position > DOMAIN - 1.6 * params.dx)) {
    particle.life = -1.0;
  }

  // Store the new kind and root next to the unchanged id.
  particle.bits = whitewater_bits(kind, id, root);
  whitewater[index] = particle;
}
