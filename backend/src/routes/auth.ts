import { randomBytes, timingSafeEqual } from "node:crypto";
import { Router, type Request } from "express";
import { readCookie, requireAuth, signSession } from "../auth/session.js";
import type { AppDeps } from "../deps.js";
import { notFound } from "../errors.js";
import { getUser, replaceUserInstallations, upsertUser } from "../db/users.js";

const STATE_COOKIE = "oauth_state";

const sameString = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const authRoutes = (deps: AppDeps): Router => {
  const router = Router();
  const { config } = deps;
  const secure = config.NODE_ENV === "production";

  const callbackUrl = (req: Request) =>
    `${config.SERVER_URL ?? `${req.protocol}://${req.get("host")}`}/api/auth/github/callback`;

  const backToFrontend = (params: Record<string, string>) =>
    `${config.FRONTEND_URL}/auth/callback#${new URLSearchParams(params).toString()}`;

  router.get("/github", (req, res) => {
    const state = randomBytes(16).toString("hex");
    res.cookie(STATE_COOKIE, state, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      maxAge: 10 * 60 * 1000,
      path: "/api/auth"
    });
    res.redirect(deps.oauth.authorizeUrl(state, callbackUrl(req)));
  });

  router.get("/github/callback", async (req, res) => {
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const expected = readCookie(req, STATE_COOKIE) ?? "";
    res.clearCookie(STATE_COOKIE, { path: "/api/auth" });

    if (req.query.error) {
      res.redirect(backToFrontend({ error: "GitHub sign-in was cancelled." }));
      return;
    }
    if (!code || !state || !expected || !sameString(state, expected)) {
      res.redirect(backToFrontend({ error: "Sign-in expired or was tampered with. Please try again." }));
      return;
    }

    try {
      const token = await deps.oauth.exchangeCode(code, callbackUrl(req));
      const [githubUser, installationIds] = await Promise.all([
        deps.oauth.getUser(token),
        deps.oauth.listInstallationIds(token)
      ]);
      const user = await upsertUser(deps.db, githubUser);
      await replaceUserInstallations(deps.db, user.id, installationIds);
      res.redirect(backToFrontend({ token: signSession(config.JWT_SECRET, user) }));
    } catch (error) {
      deps.logger.error("GitHub sign-in failed", error);
      res.redirect(backToFrontend({ error: "Could not sign in with GitHub. Please try again." }));
    }
  });

  router.get("/me", requireAuth(config.JWT_SECRET), async (req, res) => {
    const user = await getUser(deps.db, req.user!.id);
    if (!user) throw notFound("User not found");
    res.json({ user });
  });

  return router;
};
