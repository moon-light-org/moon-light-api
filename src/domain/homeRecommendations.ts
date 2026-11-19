import type { HomePlace } from "./types.js";

export type HomeSection = "popular" | "first-check-in";

export function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const radians = Math.PI / 180;
  const latDelta = (b.latitude - a.latitude) * radians;
  const lonDelta = (b.longitude - a.longitude) * radians;
  const haversine = Math.sin(latDelta / 2) ** 2 +
    Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians) * Math.sin(lonDelta / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

function byDistance(a: HomePlace, b: HomePlace): number {
  return (a.distance_km ?? Infinity) - (b.distance_km ?? Infinity);
}

export function rankHomePlaces(places: HomePlace[]) {
  const nearby = [...places].sort((a, b) => byDistance(a, b) || b.review_count + b.checkin_count - a.review_count - a.checkin_count || a.id - b.id);
  const popular = places.filter((place) => place.checkin_count + place.review_count > 0)
    .sort((a, b) => (b.checkin_count * 2 + b.review_count) - (a.checkin_count * 2 + a.review_count) || byDistance(a, b) || a.id - b.id);
  const firstCheckIn = places.filter((place) => place.checkin_count === 0)
    .sort((a, b) => byDistance(a, b) || b.review_count - a.review_count || a.id - b.id);
  return { nearby, popular, firstCheckIn };
}
