import { Router } from "express";
import { requireAuth, requireRole } from "../auth.js";
import { prisma } from "../db.js";
import { Role } from "../generated/prisma/client.js";
import { readId } from "../httpError.js";

export const staffRouter = Router();

// Every staff route needs a logged-in admin.
staffRouter.use(requireAuth, requireRole("ADMIN"));

const roles = Object.values(Role);

function isRole(value: unknown): value is Role {
  return typeof value === "string" && roles.includes(value as Role);
}

staffRouter.get("/", async (_req, res) => {
  const staff = await prisma.staff.findMany({ orderBy: { createdAt: "asc" } });
  res.json(staff);
});

staffRouter.post("/", async (req, res) => {
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const role = req.body?.role;

  if (!email.includes("@")) {
    res.status(400).json({ error: "Please enter a valid email" });
    return;
  }
  if (!isRole(role)) {
    res.status(400).json({ error: "Please choose a role" });
    return;
  }

  const existing = await prisma.staff.findUnique({ where: { email } });
  if (existing) {
    res.status(409).json({ error: `${email} is already on the staff list` });
    return;
  }

  const staff = await prisma.staff.create({ data: { email, role } });
  res.status(201).json(staff);
});

// Change someone's role, or turn their access on/off.
staffRouter.patch("/:id", async (req, res) => {
  const id = readId(req.params.id, "Staff member");
  const { role, active } = req.body ?? {};

  if (role !== undefined && !isRole(role)) {
    res.status(400).json({ error: "Unknown role" });
    return;
  }
  if (active !== undefined && typeof active !== "boolean") {
    res.status(400).json({ error: "'active' must be true or false" });
    return;
  }

  // Stop admins from locking themselves out by mistake.
  if (id === req.staff!.id && (active === false || (role && role !== "ADMIN"))) {
    res.status(400).json({ error: "You can't remove your own admin access" });
    return;
  }

  const existing = await prisma.staff.findUnique({ where: { id } });
  if (!existing) {
    res.status(404).json({ error: "Staff member not found" });
    return;
  }

  const staff = await prisma.staff.update({ where: { id }, data: { role, active } });
  res.json(staff);
});
