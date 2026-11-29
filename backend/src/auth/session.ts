import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { HttpError } from "../errors.js";

export interface SessionUser {
  id: number;
  login: string;
}

declare module "express-serve-static-core" {
  interface Request {
    user?: SessionUser;
  }
}

const SESSION_LIFETIME = "7d";

export const signSession = (secret: string, user: SessionUser): string =>
  jwt.sign({ login: user.login }, secret, { subject: String(user.id), expiresIn: SESSION_LIFETIME, algorithm: "HS256" });

export const verifySession = (secret: string, token: string): SessionUser | null => {
  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] }) as jwt.JwtPayload;
    const id = Number(payload.sub);
    if (!Number.isSafeInteger(id) || typeof payload.login !== "string") return null;
    return { id, login: payload.login };
  } catch {
    return null;
  }
};

export const requireAuth =
  (secret: string) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const header = req.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
    const user = token ? verifySession(secret, token) : null;
    if (!user) throw new HttpError(401, "Please sign in");
    req.user = user;
    next();
  };

export const readCookie = (req: Request, name: string): string | undefined => {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
};
