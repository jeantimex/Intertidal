/*
 * The plot of the miniature: where the block is cut, and where the buildings stand. Shared by the shaders that
 * bake the rock and by those that draw.
 */

/// The two sides on which the block is cut through the water: the front (y) and the right (x), in metres. They lie a few
/// cells inside the solver box at every level of detail, because water next to its walls is not drawn.
const WATER_FRONT = 0.06;
const WATER_RIGHT = 2.016;

/// Beyond WATER_FRONT the sea goes on without particles, drawn from the formula of the incoming waves. This is where the block
/// really ends in front, and its left side there.
const BLOCK_FRONT = -1.25;
const BLOCK_LEFT = 0.05;

/// Its back, and the height of the calm sea on it.
const BLOCK_BACK = 1.74;
const SEA_TOP = 0.34;

/// Foot of the lighthouse.
const TOWER_FOOT = vec3f(0.25, 0.68, 0.715);

/// Level ground around it and the cottage, seen from above: its middle and half its size.
const YARD_CENTER = vec2f(0.205, 0.640);
const YARD_HALF = vec2f(0.115, 0.110);
