import type { GeoPoint } from "./schemas/domain";

/**
 * Reads a location pasted from Google Maps: "-41.27, 174.95", or a full link containing
 * the pin (!3d…!4d…), a query (?q=…) or the map centre (@…). Short links (maps.app.goo.gl)
 * carry no coordinates and return null, as does anything outside New Zealand.
 */
export function parseLocation(text: string): GeoPoint | null {
  let input = text.trim();
  try {
    input = decodeURIComponent(input);
  } catch {
    // not URL-encoded; use as is
  }
  const N = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
  const m =
    input.match(new RegExp(`^${N}\\s*[,，\\s]\\s*${N}$`)) ??
    input.match(new RegExp(`!3d${N}!4d${N}`)) ??
    input.match(new RegExp(`[?&](?:q|query|ll)=${N},\\s*${N}`)) ??
    input.match(new RegExp(`@${N},${N}`));
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  const inNz = lat <= -28 && lat >= -53 && ((lng >= 165 && lng <= 180) || (lng >= -180 && lng <= -175));
  return inNz ? { lat, lng } : null;
}
