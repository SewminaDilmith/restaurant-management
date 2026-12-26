import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "./config.js";
import { prisma } from "./db.js";
import type { Role, Staff } from "./generated/prisma/client.js";

export const COOKIE_NAME = "session";
const SESSION_HOURS = 12;

// Let TypeScript know that requests can carry the logged-in staff member.
declare global {
  namespace Express {
    interface Request {
      staff?: Staff;
    }
  }
}

// Create the login cookie. The token only holds the staff id;
// the role is read fresh from the database on every request.
export function setSessionCookie(res: Response, staffId: number) {
  const token = jwt.sign({ staffId }, config.jwtSecret, {
    expiresIn: `${SESSION_HOURS}h`,
  });
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true, // JavaScript in the browser cannot read it
    sameSite: "lax", // not sent on requests from other websites
    secure: config.isProduction, // HTTPS only in production
    maxAge: SESSION_HOURS * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(COOKIE_NAME);
}

// Blocks the request unless a valid, active staff member is logged in.
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) {
    res.status(401).json({ error: "Not logged in" });
    return;
  }

  let staffId: number;
  try {
    const payload = jwt.verify(token, config.jwtSecret) as { staffId: number };
    staffId = payload.staffId;
  } catch {
    clearSessionCookie(res);
    res.status(401).json({ error: "Session expired, please log in again" });
    return;
  }

  const staff = await prisma.staff.findUnique({ where: { id: staffId } });
  if (!staff || !staff.active) {
    clearSessionCookie(res);
    res.status(401).json({ error: "Account not active" });
    return;
  }

  req.staff = staff;
  next();
}

// Use after requireAuth. Admins are always allowed.
export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const role = req.staff?.role;
    if (role === "ADMIN" || (role && roles.includes(role))) {
      next();
      return;
    }
    res.status(403).json({ error: "You don't have permission for this" });
  };
}

// Makes sure the ADMIN_EMAIL person exists as an active admin, so someone can always log in.
export async function ensureFirstAdmin() {
  if (!config.adminEmail) {
    console.warn("ADMIN_EMAIL is not set: no admin account was created.");
    return;
  }
  await prisma.staff.upsert({
    where: { email: config.adminEmail },
    update: { role: "ADMIN", active: true },
    create: { email: config.adminEmail, role: "ADMIN" },
  });
}
