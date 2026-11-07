import "dotenv/config";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const base = new URL("../assets/category-defaults/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("manifest.json", base), "utf8"));
const supabaseUrl = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !key || key.startsWith("sb_secret_your_")) {
  throw new Error("Set SUPABASE_URL and a real Supabase secret key");
}
const supabase = createClient(supabaseUrl, key, { auth: { persistSession: false } });
const bucket = supabase.storage.from("location-photos");
const apply = process.argv.includes("--apply");
const imageBase = `${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/public/location-photos/category-defaults/`;
const categories = Object.keys(manifest.images);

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

const mismatched = [];
for (let start = 0; ; start += 1000) {
  const { data, error } = await supabase.from("places")
    .select("id,category,main_category,image_url").like("image_url", `${imageBase}%`)
    .order("id").range(start, start + 999);
  if (error) throw error;
  mismatched.push(...data.filter((row) => row.image_url !== `${imageBase}${mainCategory(row)}.jpg`));
  if (data.length < 1000) break;
}

const idsByCategory = Object.fromEntries(categories.map((category) => [category, { missing: [], mismatched: [] }]));
for (const row of missing) {
  idsByCategory[mainCategory(row)].missing.push(row.id);
}
for (const row of mismatched) idsByCategory[mainCategory(row)].mismatched.push(row.id);
console.log("Pending by displayed category:", Object.fromEntries(Object.entries(idsByCategory).map(([key, ids]) => [key, { missing: ids.missing.length, correction: ids.mismatched.length }])));
if (!apply) {
  console.log("Dry run. Pass --apply to upload and seed images.");
  process.exit(0);
}

for (const category of categories) {
  const path = `category-defaults/${category}.jpg`;
  const image = await readFile(fileURLToPath(new URL(`${category}.jpg`, base)));
  const { error } = await bucket.upload(path, image, { contentType: "image/jpeg", upsert: true });
  if (error) throw error;
  const publicUrl = `${imageBase}${category}.jpg`;
  let updated = 0;
  const ids = idsByCategory[category].missing;
  for (let index = 0; index < ids.length; index += 400) {
    const { data, error: updateError } = await supabase.from("places")
      .update({ image_url: publicUrl }).in("id", ids.slice(index, index + 400))
      .is("image_url", null).select("id");
    if (updateError) throw updateError;
    updated += data.length;
  }
  let corrected = 0;
  const corrections = idsByCategory[category].mismatched;
  for (let index = 0; index < corrections.length; index += 400) {
    const { data, error: updateError } = await supabase.from("places")
      .update({ image_url: publicUrl }).in("id", corrections.slice(index, index + 400))
      .in("image_url", categories.map((value) => `${imageBase}${value}.jpg`)).select("id");
    if (updateError) throw updateError;
    corrected += data.length;
  }
  console.log(`${category}: uploaded ${path}; filled ${updated}; corrected ${corrected}`);
}
