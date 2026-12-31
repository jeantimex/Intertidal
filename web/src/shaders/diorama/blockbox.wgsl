/*
 * The region that the baked rock volume of the miniature covers, in metres. Stands in for rockbox.wgsl.
 *
 * It is as large as there, but lies further forward, because the block is long. Keep both values in step with render/rock.ts.
 */

/// Corner of the box with the smallest x, y and z.
const ROCK_ORIGIN = vec3f(-0.92, -1.50, 0.0);

/// Width (x), depth (y) and height (z) of the box.
const ROCK_SIZE = vec3f(3.84, 3.60, 0.96);
