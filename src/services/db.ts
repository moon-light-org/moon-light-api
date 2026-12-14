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
import type { CheckInPosition, LocationCheckIn } from "../domain/checkIn.js";

export type LocationQuery = {
  bbox?: {
    minLat: number;
    minLon: number;
    maxLat: number;
    maxLon: number;
  };
  search?: string;
  limit?: number;
};

export const activityTypes = ["checkins", "reviews", "location_requests", "location_reports"] as const;
export type ActivityType = typeof activityTypes[number];
export type ActivityPage = {
  total: number;
  items: {
    id: number;
    created_at: string;
    location: { id: number; name: string };
    status: string;
    text?: string | null;
    rating?: number | null;
  }[];
};

export interface DbService {
  listActivity(userId: number, type: ActivityType, offset: number, limit: number): Promise<ActivityPage>;
  getOrCreateUser(input: CreateUserInput): Promise<UserProfile>;
  createUser(input: CreateUserInput): Promise<UserProfile>;
  getUserByTelegramId(telegramId: string): Promise<UserProfile | null>;
  updateUserProfile(input: CreateUserInput): Promise<UserProfile>;
  listUsers(): Promise<UserProfile[]>;
  updateUserRole(userId: number, role: "admin" | "user"): Promise<UserProfile>;
  listApprovedLocations(query?: LocationQuery): Promise<Location[]>;
  listAllLocations(query?: LocationQuery): Promise<Location[]>;
  listHomePlaces(center: { latitude: number; longitude: number } | null): Promise<HomePlace[]>;
  hasPendingLocationForUser(telegramId: string): Promise<boolean>;
  createLocation(input: CreateLocationInput): Promise<Location>;
  deleteLocationById(locationId: number): Promise<void>;
  listLocationPhotos(locationId: number): Promise<LocationPhoto[]>;
  addLocationPhoto(input: CreateLocationPhotoInput): Promise<LocationPhoto>;
  listLocationReviews(locationId: number): Promise<LocationReview[]>;
  addLocationReview(input: CreateLocationReviewInput): Promise<LocationReview>;
  addLocationReport(input: CreateLocationReportInput): Promise<LocationReport>;
  createLocationCheckIn(input: CheckInPosition & { telegramId: string; locationId: number }): Promise<LocationCheckIn>;
  listLocationReports(): Promise<AdminLocationReport[]>;
  deleteLocationReviewById(reviewId: number): Promise<void>;
}
