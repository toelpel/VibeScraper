/**
 * World-space constants for tower rendering.
 * All building geometry is expressed in "cells" (width) and "floors" (height);
 * the renderer multiplies by these pixel sizes when drawing.
 */
export const CELL_PX = 32;
export const FLOOR_PX = 36;

/**
 * The tower starts at grid x=0 (center); negative cells extend left.
 * Ground is floor 0; basement uses negative floor indices.
 */
export interface GridCell {
  floor: number;
  x: number;
}
