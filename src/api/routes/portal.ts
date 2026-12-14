import { publicationRoutes } from "./publications.js";
import { createHash, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import jwt from "jsonwebtoken";
import type { DbService } from "../../services/db.js";
import { createModerationRouter } from "./admin.js";

const audience = "moonlight-web-admin";
const digest = (value: string) => createHash("sha256").update(value).digest();

export function createPortalRouter(db: DbService) {
  const router = Router();
  const {
    ADMIN_USERNAME: username,
    ADMIN_PASSWORD: password,
    ADMIN_SESSION_SECRET: secret,
  } = process.env;
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  if (
    !username ||
    !password ||
    password.length < 16 ||
    !secret ||
    secret.length < 32 ||
    password === secret
  ) {
    router.use((_req, res) => {
      res.status(503).json({ error: "Web administration is not configured." });
    });
    return router;
  }
  // Bind sessions to the current credentials so rotation invalidates existing tokens.
  const key = digest(JSON.stringify([secret, username, password]));
  const failures = new Map<string, number>();
  const reset = setInterval(() => failures.clear(), 60000);
  reset.unref();
  router.post("/login", (req, res) => {
    const ip = req.ip ?? "unknown";
    const attempts = failures.get(ip) ?? 0;
    if (attempts >= 8) {
      res.status(429).json({ error: "Too many attempts. Try again in a minute." });
      return;
    }
    const input = req.body;
    if (
      typeof input?.password !== "string" ||
      !timingSafeEqual(digest(input.password), digest(password)) ||
      input.username !== username
    ) {
      failures.set(ip, attempts + 1);
      res.status(401).json({ error: "Incorrect username or password." });
      return;
    }
    failures.delete(ip);
    const token = jwt.sign({}, key, {
      algorithm: "HS256",
      subject: username,
      audience,
      expiresIn: "30m",
    });
    res.json({ token });
  });
  router.use((req, res, next) => {
    const token = req.header("authorization")?.match(/^Bearer (\S+)$/)?.[1];
    if (token) {
      try {
        jwt.verify(token, key, { algorithms: ["HS256"], audience, subject: username });
        next();
        return;
      } catch {
        /* Missing, invalid and expired sessions require a new login. */
      }
    }
    res.status(401).json({ error: "Sign in again to continue." });
  });
  router.patch("/locations/:id/approve", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
      res.status(400).json({ error: "Invalid location." });
      return;
    }
    try {
      if (!(await db.approveLocation(id))) {
        res.status(404).json({ error: "Pending location not found." });
        return;
      }
      res.sendStatus(204);
    } catch {
      res.status(500).json({ error: "Could not approve location." });
    }
  });
  router.get(
    ["/members", "/locations", "/reports", "/locations/:id/reviews"],
    async (req, res, next) => {
      if (req.query.page === undefined) return next();
      const { page, size = "25" } = req.query;
      const id = req.params.id === undefined ? undefined : Number(req.params.id);
      if (
        typeof page !== "string" ||
        !/^[1-9]\d{0,6}$/.test(page) ||
        typeof size !== "string" ||
        !["10", "25", "50"].includes(size) ||
        (id !== undefined && (!Number.isSafeInteger(id) || id < 1))
      ) {
        res.status(400).json({ error: "Invalid page, size or location." });
        return;
      }
      const list =
        id !== undefined
          ? "reviews"
          : req.path.startsWith("/members")
            ? "members"
            : req.path.startsWith("/reports")
              ? "reports"
              : "locations";
      try {
        res.json(
          await db.listPortalPage(
            list,
            (Number(page) - 1) * Number(size),
            Number(size),
            req.query.pending === "true",
            id,
          ),
        );
      } catch {
        res.status(500).json({ error: "Could not load this page. Try refreshing." });
      }
    },
  );
  router.use(publicationRoutes(db, true));
  router.use(createModerationRouter(db));
  return router;
}
