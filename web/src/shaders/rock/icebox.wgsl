/*
 * The region of space that the baked ice of Glacier covers, in metres. Takes the place of rockbox.wgsl there.
 *
 * It is as wide and deep as the box of the other scenes, but half as high again, because ice cliffs tower over the water.
 * Keep the values in step with BOXES in render/rock.ts, which bakes the volume.
 */

/// Corner of the box with the smallest x, y and z.
const ROCK_ORIGIN = vec3f(-0.92, -0.30, 0.0);

/// Width (x), depth (y) and height (z) of the box.
const ROCK_SIZE = vec3f(3.84, 3.60, 1.44);

/// How far a shadow can reach, in metres. The low sun of this scene throws long ones.
const SHADOW_REACH = 2.2;
