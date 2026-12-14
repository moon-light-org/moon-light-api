import { publications } from "./publications.js";
import { supabase, supabaseUrl } from "../lib/supabase.js";
import type {
  AdminLocationReport,
  CreateLocationInput,
  CreateLocationPhotoInput,
  CreateLocationReportInput,
  CreateLocationReviewInput,
  CreateUserInput,
  Location,
  HomePlace,
  LocationPhoto,
  LocationReport,
  LocationReview,
  UserProfile,
} from "../domain/types.js";
import type { PortalList, PortalPage, ActivityPage, ActivityType, DbService, LocationQuery } from "./db.js";
import { createDefaultNickname } from "../domain/userDefaults.js";
import { CheckInError, checkInEligibility, type CheckInPosition, type LocationCheckIn } from "../domain/checkIn.js";
import { categoryImageUrl } from "../domain/categoryImages.js";
import { distanceKm } from "../domain/homeRecommendations.js";

type UserRow = {
  id: number;
  telegram_id: string;
  nickname: string;
  avatar_url: string | null;
  role: string | null;
  created_at: string;
};

type LocationRow = {
  id: number;
  created_by_user_id: number | null;
  btcmap_id?: number | null;
  osm_type?: string | null;
  osm_id?: number | string | null;
  name: string;
  description: string | null;
  lat: number;
  lon: number;
  category: string;
  main_category: Location["main_category"];
  addr_city?: string | null;
  addr_postcode?: string | null;
  addr_street?: string | null;
  addr_housenumber?: string | null;
  full_address?: string | null;
  phone?: string | null;
  website: string | null;
  image_url: string | null;
  opening_hours: string | null;
  bitcoin?: boolean | null;
  lightning?: boolean | null;
  raw_json?: unknown;
  is_approved: boolean;
  created_at: string;
};

type LocationPhotoRow = {
  id: number;
  location_id: number;
  user_id: number | null;
  image_url: string;
  caption: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  created_at: string;
};

type LocationReviewRow = {
  id: number;
  source: LocationReview["source"] | null;
  location_id: number;
  user_id: number | null;
  payment_status: LocationReview["payment_status"];
  wallet: LocationReview["wallet"];
  rating: number | null;
  text: string | null;
  created_at: string;
  users?: { nickname: string | null } | { nickname: string | null }[] | null;
};

type LocationReportRow = {
  id: number;
  location_id: number;
  user_id: number | null;
  reasons: LocationReport["reasons"];
  text: string | null;
  created_at: string;
};

type AdminLocationReportRow = LocationReportRow & {
  places: { name: string } | { name: string }[];
};

const AUTO_APPROVE_LOCATIONS = process.env.AUTO_APPROVE_LOCATIONS === "true";
const LOCATION_PHOTO_BUCKET = process.env.LOCATION_PHOTO_BUCKET ?? "location-photos";
const MAX_UPLOAD_BYTES = 1024 * 1024;
const LOCATION_SELECT = "id, created_by_user_id, btcmap_id, osm_type, osm_id, name, description, lat, lon, category, main_category, addr_city, addr_postcode, addr_street, addr_housenumber, full_address, phone, website, image_url, opening_hours, bitcoin, lightning, raw_json, is_approved, created_at";
const HOME_SELECT = `${LOCATION_SELECT}, location_checkins(count), location_reviews(count)`;

type HomeLocationRow = LocationRow & {
  location_checkins?: { count: number }[];
  location_reviews?: { count: number }[];
};

type ErrorWithDetails = {
  message?: unknown;
  code?: unknown;
  details?: unknown;
  hint?: unknown;
};

function toErrorPayload(error: unknown) {
  if (error instanceof Error) {
    return {
      message: error.message,
      stack: error.stack,
    };
  }

  if (typeof error === "object" && error !== null) {
    const details = error as ErrorWithDetails;
    return {
      message: typeof details.message === "string" ? details.message : "Unknown error",
      code: typeof details.code === "string" ? details.code : undefined,
      details: typeof details.details === "string" ? details.details : undefined,
      hint: typeof details.hint === "string" ? details.hint : undefined,
    };
  }

  return {
    message: "Unknown error",
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function getRawTags(rawJson: unknown): Record<string, unknown> {
  return asRecord(asRecord(rawJson)?.tags) ?? {};
}

function tagIsYes(value: unknown): boolean | null {
  const normalized = asNonEmptyString(value)?.toLowerCase();
  if (!normalized) return null;
  if (["yes", "true", "1", "bitcoin", "lightning"].includes(normalized)) return true;
  if (["no", "false", "0"].includes(normalized)) return false;
  return null;
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    const text = asNonEmptyString(value);
    if (text) return text;
  }
  return null;
}

function formatAddress(row: LocationRow, tags: Record<string, unknown>): string | null {
  const explicit = asNonEmptyString(row.full_address);
  if (explicit) return explicit;

  const houseNumber = firstString(row.addr_housenumber, tags["addr:housenumber"]);
  const street = firstString(row.addr_street, tags["addr:street"]);
  const postcode = firstString(row.addr_postcode, tags["addr:postcode"]);
  const city = firstString(row.addr_city, tags["addr:city"]);
  const line1 = [houseNumber, street].filter(Boolean).join(" ");
  const line2 = [postcode, city].filter(Boolean).join(" ");
  return [line1, line2].filter(Boolean).join(", ") || null;
}

function mapUser(row: UserRow): UserProfile {
  const normalizedRole = typeof row.role === "string" ? row.role.trim().toLowerCase() : "user";
  return {
    id: row.id,
    telegram_id: row.telegram_id,
    nickname: row.nickname,
    avatar_url: row.avatar_url,
    role: normalizedRole.length > 0 ? normalizedRole : "user",
    created_at: row.created_at,
  };
}

function mapLocation(row: LocationRow): Location {
  const tags = getRawTags(row.raw_json);
  const bitcoinFromTags = tagIsYes(tags["currency:XBT"]) ?? tagIsYes(tags["payment:onchain"]);
  const lightningFromTags = tagIsYes(tags["payment:lightning"]) ?? tagIsYes(tags["payment:lightning_contactless"]);
  return {
    id: row.id,
    user_id: row.created_by_user_id,
    name: row.name,
    description: row.description,
    latitude: row.lat,
    longitude: row.lon,
    category: row.category as Location["category"],
    main_category: row.main_category,
    website_url: firstString(row.website, tags.website),
    phone: firstString(row.phone, tags.phone, tags["contact:phone"]),
    address: formatAddress(row, tags),
    image_url: row.image_url,
    schedules: firstString(row.opening_hours, tags.opening_hours),
    accepts_bitcoin: row.bitcoin ?? bitcoinFromTags,
    accepts_lightning: row.lightning ?? lightningFromTags,
    is_approved: row.is_approved,
    created_at: row.created_at,
  };
}

function mapLocationPhoto(row: LocationPhotoRow): LocationPhoto {
  return {
    id: row.id,
    location_id: row.location_id,
    user_id: row.user_id,
    image_url: row.image_url,
    caption: row.caption,
    mime_type: row.mime_type,
    size_bytes: row.size_bytes,
    created_at: row.created_at,
  };
}

function mapLocationReview(row: LocationReviewRow): LocationReview {
  const reviewer = Array.isArray(row.users) ? row.users[0] : row.users;
  return {
    id: row.id,
    source: row.source ?? "app",
    location_id: row.location_id,
    user_id: row.user_id,
    user_nickname: reviewer?.nickname ?? null,
    payment_status: row.payment_status,
    wallet: row.wallet,
    rating: row.rating,
    text: row.text,
    created_at: row.created_at,
  };
}

function parseImageDataUrl(dataUrl: string): { bytes: Buffer; mimeType: string; extension: string } {
  const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([a-zA-Z0-9+/=]+)$/.exec(dataUrl);
  if (!match) {
    throw new Error("Unsupported image format. Use png, jpg, jpeg, webp, or gif.");
  }
  const rawMimeType = match[1];
  const base64 = match[2];
  if (!rawMimeType || !base64) {
    throw new Error("Invalid image data URL");
  }
  const mimeType = rawMimeType === "image/jpg" ? "image/jpeg" : rawMimeType;
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length > MAX_UPLOAD_BYTES) {
    throw new Error("Image must be 1MB or smaller.");
  }
  const parts = mimeType.split("/");
  const guessedExtension = parts[1];
  const extension = mimeType === "image/jpeg" ? "jpg" : guessedExtension ?? "png";
  return { bytes, mimeType, extension };
}

async function findUserByTelegramId(telegramId: string): Promise<UserProfile | null> {
  const { data, error } = await supabase
    .from("users")
    .select("id, telegram_id, nickname, avatar_url, role, created_at")
    .eq("telegram_id", telegramId)
    .single<UserRow>();

  if (error) {
    if (error.code === "PGRST116") {
      return null;
    }
    throw error;
  }

  return mapUser(data);
}

function normalizeNickname(nickname: string | null): string | null {
  if (!nickname) {
    return null;
  }
  const trimmed = nickname.trim();
  return trimmed.length ? trimmed : null;
}

function mapLocationReport(row: LocationReportRow): LocationReport {
  return {
    id: row.id,
    location_id: row.location_id,
    user_id: row.user_id,
    reasons: row.reasons,
    text: row.text,
    created_at: row.created_at,
  };
}

function mapAdminLocationReport(row: AdminLocationReportRow): AdminLocationReport {
  const { user_id: _userId, ...report } = mapLocationReport(row);
  const place = Array.isArray(row.places) ? row.places[0] : row.places;
  return {
    ...report,
    location_name: place!.name,
  };
}

async function getRequiredUserByTelegramId(telegramId: string): Promise<UserProfile> {
  const user = await findUserByTelegramId(telegramId);
  if (!user) {
    throw new Error("User not found");
  }
  return user;
}

function isUniqueNicknameViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const withCode = error as { code?: unknown; message?: unknown };
  if (withCode.code !== "23505") {
    return false;
  }
  const message = typeof withCode.message === "string" ? withCode.message.toLowerCase() : "";
  return message.includes("nickname");
}

export class SupabaseDbService implements DbService {
  readonly publications = publications;
  async listPortalPage(list: PortalList, offset: number, size: number, pending: boolean, locationId?: number): Promise<PortalPage> {
    const tables = {
      members: ["users", "id,nickname,role,created_at"],
      locations: ["places", LOCATION_SELECT],
      reports: ["location_reports", "id,location_id,user_id,reasons,text,created_at,places!inner(name)"],
      reviews: ["location_reviews", "id,source,location_id,user_id,payment_status,wallet,rating,text,created_at,users(nickname)"],
    } as const;
    const [table, fields] = tables[list];
    function query(head = false) {
      const request = supabase.from(table).select(fields, { count: "exact", head });
      if (list === "locations" && pending) request.eq("is_approved", false);
      if (list === "reviews") request.eq("location_id", locationId);
      return request;
    }
    const { data, count, error } = await query().order("created_at", { ascending: false })
      .order("id", { ascending: false }).range(offset, offset + size - 1)
      .returns<(LocationRow | AdminLocationReportRow | LocationReviewRow | UserRow)[]>();
    // Removing the last row on a page can put its offset past the end.
    if (error?.code === "PGRST103") {
      const result = await query(true);
      if (result.error) throw result.error;
      return { items: [], total: result.count ?? 0 };
    }
    if (error) throw error;
    const items = (data ?? []).map((row) => {
      switch (list) {
        case "locations": return mapLocation(row as LocationRow);
        case "reports": return mapAdminLocationReport(row as AdminLocationReportRow);
        case "reviews": return mapLocationReview(row as LocationReviewRow);
        case "members": return row as Pick<UserProfile, "id" | "nickname" | "role" | "created_at">;
      }
    });
    return { items, total: count ?? items.length };
  }

  async listActivity(userId: number, type: ActivityType, offset: number, limit: number): Promise<ActivityPage> {
    const table = {
      checkins: "location_checkins", reviews: "location_reviews",
      location_reports: "location_reports", location_requests: "places",
    }[type];
    const submission = type === "location_requests";
    const fields = submission ? "name,is_approved" :
      "location:places!inner(id,name)" + (type === "reviews" ? ",rating,text" : type === "location_reports" ? ",text" : "");
    const { data, count, error } = await supabase.from(table)
      .select(`id,created_at,${fields}`, { count: "exact" })
      .eq(submission ? "created_by_user_id" : "user_id", userId)
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(offset, offset + limit - 1)
      .returns<(ActivityPage["items"][number] & { name: string; is_approved: boolean })[]>();
    if (error) throw error;
    const items = (data ?? []).map(({ id, created_at, location, name, is_approved, rating, text }) => ({
      id, created_at, rating: rating ?? null, text: text ?? null,
      location: submission ? { id, name } : location,
      status: submission ? (is_approved ? "Approved" : "Pending review") :
        type === "reviews" ? "Published" : type === "checkins" ? "Confirmed" : "Received",
    }));
    return { total: count ?? items.length, items };
  }

  async getUserByTelegramId(telegramId: string): Promise<UserProfile | null> {
    return findUserByTelegramId(telegramId);
  }

  async createUser(input: CreateUserInput): Promise<UserProfile> {
    const normalizedNickname = normalizeNickname(input.nickname);
    const existing = await findUserByTelegramId(input.telegramId);
    if (existing) {
      throw new Error("User already exists");
    }

    const { data, error } = await supabase
      .from("users")
      .insert([
        {
          telegram_id: input.telegramId,
          nickname:
            normalizedNickname ??
            createDefaultNickname({
              telegramId: input.telegramId,
              firstName: input.firstName,
              username: input.username,
            }),
          avatar_url: input.avatarUrl,
        },
      ])
      .select("id, telegram_id, nickname, avatar_url, role, created_at")
      .single<UserRow>();

    if (error) {
      if (isUniqueNicknameViolation(error)) {
        throw new Error("Nickname is already taken");
      }
      if (error.code === "23505") {
        const fetched = await findUserByTelegramId(input.telegramId);
        if (fetched) {
          throw new Error("User already exists");
        }
      }
      throw error;
    }

    return mapUser(data);
  }

  async updateUserProfile(input: CreateUserInput): Promise<UserProfile> {
    const existing = await getRequiredUserByTelegramId(input.telegramId);
    const normalizedNickname = normalizeNickname(input.nickname);
    const shouldUpdateNickname = normalizedNickname !== null && normalizedNickname !== existing.nickname;
    const shouldUpdateAvatar = input.avatarUrl !== undefined && input.avatarUrl !== existing.avatar_url;

    if (!shouldUpdateNickname && !shouldUpdateAvatar) {
      return existing;
    }

    const payload: { nickname?: string; avatar_url?: string | null } = {};
    if (shouldUpdateNickname) {
      payload.nickname = normalizedNickname;
    }
    if (shouldUpdateAvatar) {
      payload.avatar_url = input.avatarUrl;
    }

    const { data: updated, error: updateError } = await supabase
      .from("users")
      .update(payload)
      .eq("telegram_id", input.telegramId)
      .select("id, telegram_id, nickname, avatar_url, role, created_at")
      .single<UserRow>();

    if (updateError) {
      if (isUniqueNicknameViolation(updateError)) {
        throw new Error("Nickname is already taken");
      }
      throw updateError;
    }

    return mapUser(updated);
  }

  async getOrCreateUser(input: CreateUserInput): Promise<UserProfile> {
    const existing = await findUserByTelegramId(input.telegramId);
    if (existing) {
      return this.updateUserProfile(input);
    }
    return this.createUser(input);
  }

  async listUsers(offset?: number): Promise<UserProfile[]> {
    const request = supabase
      .from("users")
      .select("id, telegram_id, nickname, avatar_url, role, created_at")
      .order("created_at", { ascending: false }).order("id", { ascending: false });
    if (offset !== undefined) request.range(offset, offset + 49);
    const { data, error } = await request;
    if (error) {
      throw error;
    }
    return (data ?? []).map((row) => mapUser(row as UserRow));
  }

  async updateUserRole(userId: number, role: "admin" | "user"): Promise<UserProfile> {
    const { data, error } = await supabase
      .from("users")
      .update({ role })
      .eq("id", userId)
      .select("id, telegram_id, nickname, avatar_url, role, created_at")
      .single<UserRow>();
    if (error) {
      throw error;
    }
    return mapUser(data);
  }

  async listApprovedLocations(query?: LocationQuery): Promise<Location[]> {
    return this.listLocationsByApproval(true, query);
  }

  async listAllLocations(query?: LocationQuery): Promise<Location[]> {
    return this.listLocationsByApproval(query?.pending ? false : null, query);
  }

  async listHomePlaces(center: { latitude: number; longitude: number } | null): Promise<HomePlace[]> {
    const radii = center ? [0.1, 0.5, 2, 10, 180] : [180];
    let rows: HomeLocationRow[] = [];
    for (const radius of radii) {
      let request = supabase.from("places").select(HOME_SELECT).eq("is_approved", true)
        .order("created_at", { ascending: false }).limit(1000);
      if (center) {
        request = request.gte("lat", Math.max(-90, center.latitude - radius))
          .lte("lat", Math.min(90, center.latitude + radius));
        const lonRadius = Math.min(180, radius / Math.max(0.2, Math.cos(center.latitude * Math.PI / 180)));
        if (center.longitude - lonRadius >= -180 && center.longitude + lonRadius <= 180) {
          request = request.gte("lon", center.longitude - lonRadius).lte("lon", center.longitude + lonRadius);
        }
      }
      const { data, error } = await request;
      if (error) throw error;
      rows = (data ?? []) as HomeLocationRow[];
      if (!center || rows.length >= 200 || radius === 180) break;
    }
    return rows.map((row) => {
      const location = mapLocation(row);
      return {
        ...location,
        distance_km: center ? Math.round(distanceKm(center, location) * 10) / 10 : null,
        checkin_count: row.location_checkins?.[0]?.count ?? 0,
        review_count: row.location_reviews?.[0]?.count ?? 0,
      };
    }).sort((a, b) => (a.distance_km ?? Infinity) - (b.distance_km ?? Infinity)).slice(0, 200);
  }

  async hasPendingLocationForUser(telegramId: string): Promise<boolean> {
    const user = await getRequiredUserByTelegramId(telegramId);
    const { count, error } = await supabase
      .from("places")
      .select("id", { count: "exact", head: true })
      .eq("created_by_user_id", user.id)
      .eq("is_approved", false);

    if (error) throw error;
    return (count ?? 0) > 0;
  }

  private async listLocationsByApproval(
    isApproved: boolean | null,
    query?: LocationQuery
  ): Promise<Location[]> {
    if (query?.search) {
      return this.searchLocationsByApproval(isApproved, query);
    }

    let request = supabase
      .from("places")
      .select(LOCATION_SELECT);

    if (isApproved !== null) {
      request = request.eq("is_approved", isApproved);
    }

    if (query?.bbox) {
      request = request
        .gte("lat", query.bbox.minLat)
        .lte("lat", query.bbox.maxLat)
        .gte("lon", query.bbox.minLon)
        .lte("lon", query.bbox.maxLon);
    }

    request = request.order("created_at", { ascending: false }).order("id", { ascending: false });
    if (query?.offset !== undefined) request = request.range(query.offset, query.offset + 49);

    if (query?.limit && Number.isFinite(query.limit) && query.limit > 0) {
      request = request.limit(Math.min(query.limit, 200));
    }

    const { data, error } = await request;

    if (error) {
      console.error("[db:listLocationsByApproval] Supabase query failed", toErrorPayload(error));
      throw error;
    }

    return (data ?? []).map((row) => mapLocation(row as LocationRow));
  }

  private async searchLocationsByApproval(
    isApproved: boolean | null,
    query: LocationQuery
  ): Promise<Location[]> {
    const search = query.search?.trim();
    if (!search) {
      const { search: _search, ...queryWithoutSearch } = query;
      return this.listLocationsByApproval(isApproved, queryWithoutSearch);
    }

    const escaped = search.replace(/[\\%_]/g, "\\$&");
    const pattern = `%${escaped}%`;
    const limit = query.limit && Number.isFinite(query.limit) && query.limit > 0
      ? Math.min(query.limit, 200)
      : 200;

    const searchColumn = (column: "name" | "description" | "category") => {
      let request = supabase
        .from("places")
        .select(LOCATION_SELECT)
        .ilike(column, pattern);

      if (isApproved !== null) {
        request = request.eq("is_approved", isApproved);
      }

      if (query.bbox) {
        request = request
          .gte("lat", query.bbox.minLat)
          .lte("lat", query.bbox.maxLat)
          .gte("lon", query.bbox.minLon)
          .lte("lon", query.bbox.maxLon);
      }

      return request.order("created_at", { ascending: false }).limit(limit);
    };

    const results = await Promise.all([
      searchColumn("name"),
      searchColumn("description"),
      searchColumn("category"),
    ]);

    const rows = new Map<number, LocationRow>();
    for (const result of results) {
      if (result.error) {
        console.error("[db:searchLocationsByApproval] Supabase query failed", toErrorPayload(result.error));
        throw result.error;
      }
      for (const row of result.data ?? []) {
        const locationRow = row as LocationRow;
        rows.set(locationRow.id, locationRow);
      }
    }

    return [...rows.values()]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, limit)
      .map(mapLocation);
  }

  async createLocation(input: CreateLocationInput): Promise<Location> {
    const user = await getRequiredUserByTelegramId(input.telegramId);

    if (!AUTO_APPROVE_LOCATIONS && await this.hasPendingLocationForUser(input.telegramId)) {
      throw new Error("You already have a location awaiting confirmation. You can add another after it is approved.");
    }

    const { data, error } = await supabase
      .from("places")
      .insert([
        {
          osm_type: "user",
          osm_id: Date.now(),
          created_by_user_id: user.id,
          name: input.name,
          description: input.description,
          lat: input.latitude,
          lon: input.longitude,
          category: input.category,
          main_category: input.mainCategory,
          website: input.websiteUrl,
          image_url: input.imageUrl ?? categoryImageUrl(supabaseUrl, input.mainCategory),
          opening_hours: input.schedules,
          is_approved: AUTO_APPROVE_LOCATIONS,
          bitcoin: true,
        },
      ])
      .select(LOCATION_SELECT)
      .single<LocationRow>();

    if (error) {
      if (error.code === "23505") {
        throw new Error("You already have a location awaiting confirmation. You can add another after it is approved.");
      }
      throw error;
    }

    return mapLocation(data);
  }

  async approveLocation(locationId: number): Promise<boolean> {
    const { data, error } = await supabase.from("places")
      .update({ is_approved: true }).eq("id", locationId).eq("is_approved", false)
      .select("id").maybeSingle();
    if (error) throw error;
    return Boolean(data);
  }

  async deleteLocationById(locationId: number): Promise<void> {
    const { error: reportsError } = await supabase
      .from("location_reports")
      .delete()
      .eq("location_id", locationId);
    if (reportsError) {
      throw reportsError;
    }
    const { error: reviewsError } = await supabase
      .from("location_reviews")
      .delete()
      .eq("location_id", locationId);
    if (reviewsError) {
      throw reviewsError;
    }

    const { error: photosError } = await supabase
      .from("location_photos")
      .delete()
      .eq("location_id", locationId);
    if (photosError) {
      throw photosError;
    }

    const { error: locationError } = await supabase
      .from("places")
      .delete()
      .eq("id", locationId);
    if (locationError) {
      throw locationError;
    }
  }

  async listLocationPhotos(locationId: number): Promise<LocationPhoto[]> {
    const { data, error } = await supabase
      .from("location_photos")
      .select("id, location_id, user_id, image_url, caption, mime_type, size_bytes, created_at")
      .eq("location_id", locationId)
      .order("created_at", { ascending: false });
    if (error) {
      throw error;
    }
    return (data ?? []).map((row) => mapLocationPhoto(row as LocationPhotoRow));
  }

  async addLocationPhoto(input: CreateLocationPhotoInput): Promise<LocationPhoto> {
    const user = await getRequiredUserByTelegramId(input.telegramId);
    const parsed = parseImageDataUrl(input.dataUrl);
    const path = `${input.locationId}/${Date.now()}-${user.id}.${parsed.extension}`;
    const { error: uploadError } = await supabase.storage
      .from(LOCATION_PHOTO_BUCKET)
      .upload(path, parsed.bytes, {
        contentType: parsed.mimeType,
        upsert: false,
      });
    if (uploadError) {
      throw uploadError;
    }
    const { data: publicUrlData } = supabase.storage.from(LOCATION_PHOTO_BUCKET).getPublicUrl(path);
    const { data, error } = await supabase
      .from("location_photos")
      .insert([
        {
          location_id: input.locationId,
          user_id: user.id,
          image_url: publicUrlData.publicUrl,
          mime_type: parsed.mimeType,
          size_bytes: parsed.bytes.length,
        },
      ])
      .select("id, location_id, user_id, image_url, caption, mime_type, size_bytes, created_at")
      .single<LocationPhotoRow>();
    if (error) {
      throw error;
    }
    return mapLocationPhoto(data);
  }

  async listLocationReviews(locationId: number, offset?: number): Promise<LocationReview[]> {
    const request = supabase
      .from("location_reviews")
      .select("id, source, location_id, user_id, payment_status, wallet, rating, text, created_at, users(nickname)")
      .eq("location_id", locationId)
      .order("created_at", { ascending: false }).order("id", { ascending: false });
    if (offset !== undefined) request.range(offset, offset + 49);
    const { data, error } = await request;
    if (error) {
      throw error;
    }
    return (data ?? []).map((row) => mapLocationReview(row as LocationReviewRow));
  }

  async addLocationReview(input: CreateLocationReviewInput): Promise<LocationReview> {
    const user = await getRequiredUserByTelegramId(input.telegramId);
    const text = input.text?.trim() || null;
    const { data, error } = await supabase
      .from("location_reviews")
      .insert([
        {
          source: "app",
          location_id: input.locationId,
          user_id: user.id,
          payment_status: input.paymentStatus,
          wallet: input.wallet,
          rating: input.rating,
          text,
        },
      ])
      .select("id, source, location_id, user_id, payment_status, wallet, rating, text, created_at")
      .single<LocationReviewRow>();
    if (error) {
      throw error;
    }
    return { ...mapLocationReview(data), user_nickname: user.nickname };
  }

  async createLocationCheckIn(input: CheckInPosition & { telegramId: string; locationId: number }): Promise<LocationCheckIn> {
    const user = await getRequiredUserByTelegramId(input.telegramId);
    const { data: place, error: placeError } = await supabase
      .from("places")
      .select("id, lat, lon, is_approved")
      .eq("id", input.locationId)
      .maybeSingle();
    if (placeError) throw placeError;
    if (!place?.is_approved) throw new CheckInError("Place not found.", 404);
    const latitude = Number(place.lat);
    const longitude = Number(place.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      throw new CheckInError("This place has no valid map position.", 422);
    }

    const eligibility = checkInEligibility(input, { latitude, longitude });
    if (eligibility === "out_of_range") {
      throw new CheckInError("You need to be within 100 m of this place to check in.", 422, "TOO_FAR");
    }
    if (eligibility === "uncertain") {
      throw new CheckInError("Location accuracy is too low to confirm you are within 100 m. Try again.", 422, "LOW_ACCURACY");
    }

    const { data, error } = await supabase.rpc("create_location_checkin", {
      p_user_id: user.id,
      p_location_id: place.id,
    });
    if (error) throw error;
    if (!data || typeof data !== "object") throw new Error("Invalid check-in response from database");
    if (data.status === "cooldown") {
      throw new CheckInError(`You can check in to this place again after ${new Date(data.nextEligibleAt).toLocaleString()}.`, 409, "COOLDOWN", data.nextEligibleAt);
    }
    if (data.status !== "ok" || typeof data.id !== "number" ||
        typeof data.checkedInAt !== "string" || typeof data.nextEligibleAt !== "string") {
      throw new Error("Invalid check-in response from database");
    }
    return { id: data.id, checkedInAt: data.checkedInAt, nextEligibleAt: data.nextEligibleAt };
  }

  async addLocationReport(input: CreateLocationReportInput): Promise<LocationReport> {
    const user = await getRequiredUserByTelegramId(input.telegramId);
    const { data, error } = await supabase
      .from("location_reports")
      .insert([
        {
          location_id: input.locationId,
          user_id: user.id,
          reasons: input.reasons,
          text: input.text,
        },
      ])
      .select("id, location_id, user_id, reasons, text, created_at")
      .single<LocationReportRow>();
    if (error) {
      throw error;
    }
    return mapLocationReport(data);
  }

  async listLocationReports(offset?: number): Promise<AdminLocationReport[]> {
    const request = supabase
      .from("location_reports")
      .select("id, location_id, user_id, reasons, text, created_at, places!inner(name)")
      .order("created_at", { ascending: false }).order("id", { ascending: false });
    if (offset !== undefined) request.range(offset, offset + 49);
    const { data, error } = await request;
    if (error) {
      throw error;
    }
    return (data ?? []).map((row) => mapAdminLocationReport(row as AdminLocationReportRow));
  }

  async deleteLocationReviewById(reviewId: number): Promise<void> {
    const { error } = await supabase
      .from("location_reviews")
      .delete()
      .eq("id", reviewId);
    if (error) {
      throw error;
    }
  }
}
