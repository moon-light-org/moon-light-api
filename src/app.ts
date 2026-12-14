import { publicationRoutes } from "./api/routes/publications.js";
import { createPortalRouter } from "./api/routes/portal.js";
import express from "express";
import cors from "cors";
import { softTelegramAuth } from "./middleware/telegramAuth.js";
import { createUsersRouter } from "./api/routes/users.js";
import { createLocationsRouter } from "./api/routes/locations.js";
import { createHomeRouter } from "./api/routes/home.js";
import { createAdminRouter } from "./api/routes/admin.js";
import type { DbService } from "./services/db.js";

export function createApp(db: DbService) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use("/api/portal", createPortalRouter(db));
  app.use(softTelegramAuth);

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.use("/api", publicationRoutes(db));
  app.use("/api/users", createUsersRouter(db));
  app.use("/api/locations", createLocationsRouter(db));
  app.use("/api/home", createHomeRouter(db));
  app.use("/api/admin", createAdminRouter(db));

  return app;
}
