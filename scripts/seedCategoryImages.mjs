import "dotenv/config";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const base = new URL("../assets/category-defaults/abstract-v2/", import.meta.url);
const categories = ["accommodation", "bitcoin", "food_drink", "other", "retail", "services"];
const supabaseUrl = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !key || key.startsWith("sb_secret_your_")) {
  throw new Error("Set SUPABASE_URL and a real Supabase secret key");
}
const supabase = createClient(supabaseUrl, key, { auth: { persistSession: false } });
const bucket = supabase.storage.from("location-photos");
const apply = process.argv.includes("--apply");
const imageBase = `${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/public/location-photos/category-defaults/`;
const desiredUrl = (category) => `${imageBase}abstract-v2/${category}.png`;

function mainCategory(row) {
  const value = row.main_category;
  const legacy = (row.category ?? "").toLowerCase();
  if (value !== "other" && categories.includes(value)) return value;
  if (/(hotel|hostel|lodging|camp|accommodation)/.test(legacy)) return "accommodation";
  if (/(bitcoin|atm|exchange)/.test(legacy)) return "bitcoin";
  if (/(food|restaurant|bar|cafe|bakery)/.test(legacy)) return "food_drink";
  if (/(shop|store|grocery|market|retail)/.test(legacy)) return "retail";
  if (/(service|repair|professional)/.test(legacy)) return "services";
  return categories.includes(value) ? value : "other";
}

const missing = [];
for (let start = 0; ; start += 1000) {
  const { data, error } = await supabase.from("places")
    .select("id,category,main_category").is("image_url", null).order("id").range(start, start + 999);
  if (error) throw error;
  missing.push(...data);
  if (data.length < 1000) break;
}

const outdated = [];
for (let start = 0; ; start += 1000) {
  const { data, error } = await supabase.from("places")
    .select("id,category,main_category,image_url").like("image_url", `${imageBase}%`)
    .order("id").range(start, start + 999);
  if (error) throw error;
  outdated.push(...data.filter((row) => row.image_url !== desiredUrl(mainCategory(row))));
  if (data.length < 1000) break;
}

const idsByCategory = Object.fromEntries(categories.map((category) => [category, { missing: [], outdated: [] }]));
for (const row of missing) {
  idsByCategory[mainCategory(row)].missing.push(row.id);
}
for (const row of outdated) idsByCategory[mainCategory(row)].outdated.push(row.id);
console.log("Pending by displayed category:", Object.fromEntries(Object.entries(idsByCategory).map(([key, ids]) => [key, { missing: ids.missing.length, replacingDefault: ids.outdated.length }])));
if (!apply) {
  console.log("Dry run. Pass --apply to upload and seed images.");
  process.exit(0);
}

for (const category of categories) {
  const path = `category-defaults/abstract-v2/${category}.png`;
  const image = await readFile(fileURLToPath(new URL(`${category}.png`, base)));
  const { error } = await bucket.upload(path, image, { contentType: "image/png", upsert: true });
  if (error) throw error;
  const publicUrl = desiredUrl(category);
  let updated = 0;
  const ids = idsByCategory[category].missing;
  for (let index = 0; index < ids.length; index += 400) {
    const { data, error: updateError } = await supabase.from("places")
      .update({ image_url: publicUrl }).in("id", ids.slice(index, index + 400))
      .is("image_url", null).select("id");
    if (updateError) throw updateError;
    updated += data.length;
  }
  let replaced = 0;
  const corrections = idsByCategory[category].outdated;
  for (let index = 0; index < corrections.length; index += 400) {
    const { data, error: updateError } = await supabase.from("places")
      .update({ image_url: publicUrl }).in("id", corrections.slice(index, index + 400))
      .like("image_url", `${imageBase}%`).select("id");
    if (updateError) throw updateError;
    replaced += data.length;
  }
  console.log(`${category}: uploaded ${path}; filled ${updated}; replaced ${replaced}`);
}
