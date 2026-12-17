const EARTH_RADIUS_KM = 6371;
/** Roads run roughly a quarter longer than the straight line. */
const ROAD_DISTANCE_FACTOR = 1.25;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Great-circle distance between two WGS84 points, in kilometres. */
export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Estimated road distance in kilometres (one decimal): the straight line plus
 * 25%. Used wherever a distance is charged for or shown, so they always match.
 */
export function approxRoadKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const km = haversineKm(lat1, lon1, lat2, lon2) * ROAD_DISTANCE_FACTOR;
  return Math.round(km * 10) / 10;
}
