// Building downwash check. Air tumbling over a tall building close to the
// chimney can drag smoke to the ground. EPA "good engineering practice" says a
// chimney is clear of a building when it is at least Hb + 1.5 L tall, where L is
// the smaller of the building's height and width, and the effect reaches 5 L.

export const ASSUMED_BUILDING_HEIGHT = 6; // two floors, when OpenStreetMap has no height
const METRES_PER_LEVEL = 3;

/** Height in metres from OpenStreetMap tags, and whether it had to be assumed. */
export function buildingHeight(tags = {}) {
  const height = Number.parseFloat(tags.height ?? tags['building:height']);
  if (height > 0) return { height, assumed: false };
  const levels = Number.parseFloat(tags['building:levels']);
  if (levels > 0) return { height: levels * METRES_PER_LEVEL, assumed: false };
  return { height: ASSUMED_BUILDING_HEIGHT, assumed: true };
}

/**
 * @param {number} stackHeight
 * @param {Array<{height:number, width:number, distance:number}>} buildings
 * @returns {Array<object>} buildings that may pull smoke down, worst first
 */
export function downwashBuildings(stackHeight, buildings) {
  return buildings
    .map((building) => {
      const L = Math.min(building.height, building.width);
      return { ...building, clearHeight: building.height + 1.5 * L, reach: 5 * L };
    })
    .filter((b) => b.distance <= b.reach && stackHeight < b.clearHeight)
    .sort((a, b) => b.clearHeight - a.clearHeight);
}
