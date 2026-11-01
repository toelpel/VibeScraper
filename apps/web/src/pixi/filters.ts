import type { BindGroup, Renderer } from "pixi.js";

/**
 * Call right before `app.destroy()` on any app that has rendered a filter.
 *
 * Pixi's FilterSystem binds each pass's input texture into one renderer-wide
 * `_globalFilterBindGroup`, and `FilterSystem.destroy()` never releases it
 * (pixi.js 8.22.0). On teardown the renderer then prunes its screen-sized
 * textures from the global TexturePool, and Pixi warns "[BindGroup] a
 * 'textureSource' / 'textureSampler' was destroyed while still bound to a
 * shader" for the texture of the last filter pass. Destroying the bind
 * group first unhooks it. Drop this once Pixi releases it itself.
 */
export function releaseFilterBindGroup(renderer: Renderer): void {
  const filterSystem = (renderer as unknown as { filter?: { _globalFilterBindGroup?: BindGroup } }).filter;
  filterSystem?._globalFilterBindGroup?.destroy();
}
