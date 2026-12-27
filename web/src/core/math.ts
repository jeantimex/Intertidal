/*
 * Small math helpers.
 */

/** Factor from degrees to radians. */
export const DEGREE = Math.PI / 180;

export const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
