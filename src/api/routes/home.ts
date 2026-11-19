import { Router, type Request, type Response } from "express";
import { rankHomePlaces, type HomeSection } from "../../domain/homeRecommendations.js";
import { resolveHomePosition } from "../../domain/homePosition.js";
import type { DbService } from "../../services/db.js";

export function createHomeRouter(db: DbService) {
  const router = Router();

  async function load(req: Request, res: Response, section?: HomeSection) {
    let position;
    try {
      position = resolveHomePosition(req.query as Record<string, unknown>, req.headers);
    } catch {
      res.status(400).json({ error: "Invalid location coordinates." });
      return;
    }
    try {
      const ranked = rankHomePlaces(await db.listHomePlaces(position.center));
      if (section) {
        const rawOffset = Number(req.query.offset ?? 0);
        if (!Number.isInteger(rawOffset) || rawOffset < 0) {
          res.status(400).json({ error: "Invalid offset." });
          return;
        }
        const places = section === "popular" ? ranked.popular : ranked.firstCheckIn;
        res.json({ ...position, places: places.slice(rawOffset, rawOffset + 20), total: places.length, nextOffset: rawOffset + 20 < places.length ? rawOffset + 20 : null });
        return;
      }
      res.json({ ...position, nearby: ranked.nearby.slice(0, 10), popular: ranked.popular.slice(0, 5), firstCheckIn: ranked.firstCheckIn.slice(0, 5) });
    } catch (error) {
      console.error("[home] Failed to load recommendations", error);
      res.status(500).json({ error: "Failed to load places." });
    }
  }

  router.get("/", (req, res) => { void load(req, res); });
  router.get("/:section", (req, res) => {
    if (req.params.section !== "popular" && req.params.section !== "first-check-in") {
      res.status(404).json({ error: "Unknown section." });
      return;
    }
    void load(req, res, req.params.section);
  });
  return router;
}
