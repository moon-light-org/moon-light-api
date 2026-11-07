import assert from "node:assert/strict";
import { LocationMainCategory } from "../dist/domain/types.js";
import { categoryImageUrl } from "../dist/domain/categoryImages.js";

for (const category of Object.values(LocationMainCategory)) {
  assert.equal(
    categoryImageUrl("https://example.supabase.co/", category),
    `https://example.supabase.co/storage/v1/object/public/location-photos/category-defaults/${category}.jpg`
  );
}
console.log("category image tests passed");
