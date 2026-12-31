/*
 * Turns the summed particle splats into a clean density between 0 (air) and 1 (water).
 *
 * When:   once per drawn frame, on listed blocks, after splat.wgsl and blocks.wgsl.
 * Input:  densitySums, fillLevels, solidDistance. Output: surfaceDensity, not yet smoothed.
 * Two repairs happen here: next to rock the density is raised, and deep water is filled in from the solver's grid.
 * With low waves the calm sea takes the place of the particles (calmsea.wgsl).
 */

/// Sums of the splats as integers, 4096 = the peak of one particle (splat.wgsl).
@group(0) @binding(1) var<storage, read_write> densitySums: array<u32>;
/// Smoothed share of each solver cell that is filled with water.
@group(0) @binding(2) var<storage, read> fillLevels: array<f32>;
/// Distance to the rock at the nodes of the solver grid, metres; negative inside it.
@group(0) @binding(3) var<storage, read> solidDistance: array<f32>;
/// The result, one value per voxel, x fastest.
@group(0) @binding(4) var<storage, read_write> surfaceDensity: array<f32>;
/// Height of the calm sea, see calmsea.wgsl.
@group(0) @binding(5) var<storage, read> calmSea: array<vec4f>;

/// Width of the strip along the open sides of the box that is cut off a block, metres. 0 for other scenes.
override CUT: f32 = 0.0;

/// Voxels over which the density of the calm sea falls from 1 to 0. Wide enough for normals to see only the slope.
const CALM_FALLOFF = 8.0;

/// Interpolate a solver grid between its eight nearest values. `field` 0 is the fill level, 1 the distance to rock.
/// `position` is in solver cells.
fn sample_trilinear(field: u32, position: vec3f) -> f32 {
  let spot = grid_spot(position);
  let strides = cell_strides();

  // The three bits of `i` say which corner it is: along x, y and z.
  var values: array<f32, 8>;
  for (var i = 0u; i < 8u; i++) {
    let index = spot.index + (i & 1u) * strides.x + ((i >> 1u) & 1u) * strides.y + (i >> 2u);
    if (field == 0u) {
      values[i] = fillLevels[index];
    } else {
      values[i] = solidDistance[index];
    }
  }

  return
    trilinear(
      vec4f(values[0], values[1], values[2], values[3]),
      vec4f(values[4], values[5], values[6], values[7]),
      spot.fraction,
    );
}

/// Compute the density of one voxel.
@compute @workgroup_size(8, 8, 4)
fn main(@builtin(workgroup_id) workgroup: vec3u, @builtin(local_invocation_id) local: vec3u) {
  let voxel = block_origin(workgroup) + local;
  if (any(voxel >= params.surfaceSize)) {
    return;
  }

  // Centre of the voxel in solver cells, which are two voxels wide.
  let index = (voxel.z * params.surfaceSize.y + voxel.y) * params.surfaceSize.x + voxel.x;
  let cellPosition = (vec3f(voxel) + 0.5) * 0.5;

  // Undo the fixed point, then scale so that water at rest gives 1. With 8 particles per cell there is one per voxel,
  // and the volume under the kernel (1 - r²/R²)³ is 4 pi R³ * 16/315, which is 9.97 for R = 2.5 voxels.
  var density = f32(densitySums[index]) / 4096.0 / 9.97;

  // Leave zeros behind for the next frame. Every voxel that was added to is visited here, so the buffer never has to be
  // cleared as a whole.
  densitySums[index] = 0u;

  // Fill levels belong to cell centres, hence minus one half. Rock distances belong to the nodes.
  let fill = sample_trilinear(0u, cellPosition - 0.5);

  // Next to rock half the kernel is missing, because no particles are inside it. Without this correction the water
  // would seem to end before it touches the rock. The limit of 0.45 keeps thin spray on rock from swelling.
  if (density > 0.02) {
    density /= max(smooth_ramp(-0.9, 0.9, sample_trilinear(1u, cellPosition) * params.invDx), 0.45);
  }

  // Particles in full cells are not splatted, to save time. There the fill level says that this is water.
  density = clamp(max(density, smooth_ramp(0.84, 0.95, fill)), 0.0, 1.0);

  // A calm sea. Its density falls evenly with height, and crosses the drawn level of 0.36 (water.wgsl) at the surface.
  if (params.calmShare > 0.0) {
    let place = (vec3f(voxel) + 0.5) * params.voxel;
    var calm = select(0.0, 1.0, place.z < SEA_LEVEL);
    if (abs(place.z - SEA_LEVEL) < 0.12) {
      let height = calm_height(place.xy, params.displayOffset);
      calm = clamp(0.36 + (height - place.z) / (CALM_FALLOFF * params.voxel), 0.0, 1.0);
    }
    density = mix(density, calm, params.calmShare);
  }

  // Where a block is cut, the water is given by the wave formula anyway (waves.wgsl). Draw it from the formula as well:
  // the particles there come and go, and would leave holes in what should look like a clean cut through glass.
  if (CUT > 0.0) {
    let place = (vec3f(voxel) + 0.5) * params.voxel;
    let fromEdge = select(min(place.y, DOMAIN.x - place.x), place.y, has_breakers()) - CUT;
    if (fromEdge < 0.15 && abs(place.z - SEA_LEVEL) < 0.24) {
      let formula = 0.36 + (sea_surface(place.xy) - place.z) / 0.08;
      // Near the edge the particles are held to the formula (g2p.wgsl). The gentle fall of its density turns what is left of a
      // difference in height into a slope instead of a step.
      density = clamp(mix(formula, density, smooth_ramp(0.0, 0.145, fromEdge)), 0.0, 1.0);
    } else if (fromEdge < 0.17 && place.z <= SEA_LEVEL - 0.24) {
      density = 1.0;
    }
  }
  surfaceDensity[index] = density;
}
