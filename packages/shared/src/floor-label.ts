/**
 * The one way a floor index is shown to the player. Internally the ground
 * floor is 0 and basements are negative; on screen the ground floor is
 * "EG", the floor above it is "Etage 2" (so a tower with rooms on index 9
 * has reached "Etage 10"), and basements are "U1" … "U4".
 *
 * Every panel used to format this itself — some 0-based, some 1-based — so
 * a room shown as "Etage 9" fulfilled the goal "Etage 10 erreichen".
 */
export function floorLabel(floor: number): string {
  if (floor === 0) return "EG";
  if (floor < 0) return `U${-floor}`;
  return `Etage ${floor + 1}`;
}

/** Compact variant for tight spots (badges, the mini map): "EG", "2", "U1". */
export function floorShort(floor: number): string {
  if (floor === 0) return "EG";
  if (floor < 0) return `U${-floor}`;
  return String(floor + 1);
}
