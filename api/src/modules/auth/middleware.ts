import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { db } from "../../db";
import { can, type Action } from "./permissions";

export function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not set");
  return secret;
}

export const requireAuth: RequestHandler = async (req, res, next) => {
  const token = req.headers.authorization?.replace(/^Bearer /, "");
  let id: string;
  try {
    id = (jwt.verify(token ?? "", jwtSecret()) as { sub: string }).sub;
  } catch {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  // Read the staff record each time, so switching someone off works at once
  const staff = await db.staff.findUnique({ where: { id } });
  if (!staff?.active) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  res.locals.staff = staff;
  next();
};

export const requirePermission =
  (action: Action): RequestHandler =>
  (_req, res, next) => {
    if (!can(res.locals.staff.role, action)) {
      res.status(403).json({ error: "forbidden" });
      return;
    }
    next();
  };
