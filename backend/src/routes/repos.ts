import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth/session.js";
import { getRepository, getRepositoryAccess, listRepositoriesForUser, updateRepositorySettings } from "../db/repositories.js";
import { SEVERITIES } from "../db/types.js";
import type { AppDeps } from "../deps.js";
import { HttpError, notFound } from "../errors.js";

export const idParam = z.coerce.number().int().positive();

const settingsSchema = z
  .object({
    enabled: z.boolean(),
    min_severity: z.enum(SEVERITIES),
    ignore_paths: z
      .array(z.string().trim().max(200))
      .max(30)
      .transform((paths) => [...new Set(paths.filter(Boolean))])
  })
  .partial()
  .strict();

export const repoRoutes = (deps: AppDeps): Router => {
  const router = Router();
  router.use(requireAuth(deps.config.JWT_SECRET));

  router.get("/", async (req, res) => {
    res.json({ repositories: await listRepositoriesForUser(deps.db, req.user!.id) });
  });

  router.patch("/:id", async (req, res) => {
    const id = idParam.parse(req.params.id);
    const changes = settingsSchema.parse(req.body);
    const access = await getRepositoryAccess(deps.db, req.user!.id, id);
    if (!access) throw notFound("Repository not found");
    if (!access.can_write) throw new HttpError(403, "You need write access to this repository to change its settings");
    const current = (await getRepository(deps.db, id))!;
    const updated = await updateRepositorySettings(deps.db, id, {
      enabled: changes.enabled ?? current.enabled,
      min_severity: changes.min_severity ?? current.min_severity,
      ignore_paths: changes.ignore_paths ?? current.ignore_paths
    });
    res.json({ repository: updated });
  });

  return router;
};
