import { Router, type Response, type Request, type NextFunction } from "express";
import type { DbService } from "../../services/db.js";
import type { Kind } from "../../services/publications.js";
import { requireTelegramAuth, type TelegramAuthRequest } from "../../middleware/telegramAuth.js";

function parsePost(body: unknown, kind: Kind) {
  const input = body as Record<string, unknown> | null;
  const title = typeof input?.title === "string" ? input.title.trim() : "";
  const text = typeof input?.body === "string" ? input.body.trim() : "";
  if (!title || !text || title.length > 140 || text.length > 20000) return null;
  let source_url = null;
  if (kind === "newsfeed" && input?.source_url) {
    if (typeof input.source_url !== "string" || !URL.canParse(input.source_url)) return null;
    const url = new URL(input.source_url);
    if (url.protocol !== "https:" || url.username || url.password || url.href.length > 2048) return null;
    source_url = url.href;
  }
  return { title, body: text, source_url };
}

export function publicationRoutes(db: DbService, admin = false) {
  const router = Router();
  const store = db.publications;
  async function member(req: TelegramAuthRequest, res: Response) {
    const user = await db.getUserByTelegramId(req.telegram!.user.id);
    if (!user || !Number.isSafeInteger(user.id) || user.id < 1) {
      res.status(403).json({ error: "Create a profile first." });
      return null;
    }
    return user;
  }
  function list(kind: Kind, mine = false) {
    return async (req: TelegramAuthRequest, res: Response) => {
      const { page = "1", size = "10" } = req.query;
      if (
        typeof page !== "string" ||
        !/^[1-9]\d{0,6}$/.test(page) ||
        typeof size !== "string" ||
        !/^[1-9]\d?$/.test(size) ||
        Number(size) > 50
      ) {
        res.status(400).json({ error: "Invalid pagination." });
        return;
      }
      const user = mine ? await member(req, res) : null;
      if (mine && !user) return;
      if (mine) res.set("Cache-Control", "private, no-store");
      res.json(
        await store.list({
          kind,
          size: Number(size),
          offset: (Number(page) - 1) * Number(size),
          scope: admin ? "admin" : mine ? "mine" : "public",
          ...(user ? { authorId: user.id } : {}),
          pending: admin && req.query.pending === "true",
        }),
      );
    };
  }
  for (const kind of ["articles", "newsfeed"] as const) {
    router.get("/" + kind, list(kind));
    if (admin)
      router.delete("/" + kind + "/:id", async (req, res) => {
        await store.remove(kind, req.params.id!);
        res.sendStatus(204);
      });
  }
  const kind = admin ? "newsfeed" : "articles";
  if (!admin) {
    router.get("/users/me/articles", requireTelegramAuth, list("articles", true));
    router.post("/articles", requireTelegramAuth);
  } else {
    router.patch("/articles/:id", async (req, res) => {
      const status = req.body?.status;
      if (status !== "published" && status !== "rejected") {
        res.status(400).json({ error: "Choose approve or reject." });
        return;
      }
      if (!(await store.decide(req.params.id, status))) {
        res.status(409).json({ error: "This submission is no longer pending. Refresh the list." });
        return;
      }
      res.sendStatus(204);
    });
  }
  router.post("/" + kind, async (req: TelegramAuthRequest, res) => {
    const input = parsePost(req.body, kind);
    if (!input) {
      res
        .status(400)
        .json({ error: "Enter a title and body within the limits, and use HTTPS for any source link." });
      return;
    }
    if (admin) {
      res.status(201).json(await store.create(input, { kind: "newsfeed" }));
      return;
    }
    const user = await member(req, res);
    if (user) res.status(201).json(await store.create(input, { kind: "articles", authorId: user.id }));
  });
  router.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error("Publication request failed", (error as { code?: string })?.code);
    res.status(503).json({ error: "Publishing is unavailable. Please try again later." });
  });
  return router;
}
