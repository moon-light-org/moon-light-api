export type HomePosition = { latitude: number; longitude: number };
export type HomeLocationSource = "precise" | "ip" | "none";

function parseCoordinate(value: unknown, min: number, max: number): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max ? number : null;
}

export function resolveHomePosition(
  query: Record<string, unknown>,
  headers: Record<string, string | string[] | undefined>,
): { center: HomePosition | null; source: HomeLocationSource } {
  const hasPrecise = query.lat !== undefined || query.lon !== undefined;
  if (hasPrecise) {
    const latitude = parseCoordinate(query.lat, -90, 90);
    const longitude = parseCoordinate(query.lon, -180, 180);
    if (latitude === null || longitude === null) throw new Error("Invalid location coordinates.");
    return { center: { latitude, longitude }, source: "precise" };
  }
  const latitude = parseCoordinate(headers["x-vercel-ip-latitude"], -90, 90);
  const longitude = parseCoordinate(headers["x-vercel-ip-longitude"], -180, 180);
  return latitude !== null && longitude !== null
    ? { center: { latitude, longitude }, source: "ip" }
    : { center: null, source: "none" };
}
