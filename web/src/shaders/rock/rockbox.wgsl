/*
 * The region of space that the baked rock volume covers, in metres. Shared by every shader that reads the volume.
 * Glacier uses icebox.wgsl instead.
 *
 * The box is larger than the water box (which starts at the origin and measures 2.076 x 1.74 x 0.876 m), so that rock
 * goes on past the edges of the simulation and fills the picture.
 *
 * Keep both values in step with BOXES in render/rock.ts, which bakes the volume.
 */

/// Corner of the box with the smallest x, y and z.
const ROCK_ORIGIN = vec3f(-0.92, -0.30, 0.0);

/// Width (x), depth (y) and height (z) of the box.
const ROCK_SIZE = vec3f(3.84, 3.60, 0.96);

/// How far a shadow can reach, in metres.
const SHADOW_REACH = 1.0;
