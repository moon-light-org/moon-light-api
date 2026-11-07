import type { LocationMainCategory } from "./types.js";

export function categoryImageUrl(supabaseUrl: string, category: LocationMainCategory): string {
  return `${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/public/location-photos/category-defaults/${category}.jpg`;
}
