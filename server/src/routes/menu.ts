import { Router } from "express";
import { requireAuth, requireRole } from "../auth.js";
import { prisma } from "../db.js";
import { Category } from "../generated/prisma/client.js";
import { readId } from "../httpError.js";
import { broadcast } from "../live.js";

export const menuRouter = Router();

// Everyone who is logged in can see the menu; only admins can change it.
menuRouter.use(requireAuth);

const categories = Object.values(Category);

// --- Input checks. Each returns an error message, or null if the value is fine. ---

function checkPrice(value: unknown): string | null {
  const text = String(value ?? "");
  // A positive number with at most 2 decimals, e.g. 1250 or 1250.50
  if (!/^\d+(\.\d{1,2})?$/.test(text) || Number(text) <= 0) {
    return "Price must be a positive amount, e.g. 1250 or 1250.50";
  }
  return null;
}

function checkWholeNumber(value: unknown, label: string): string | null {
  if (!Number.isInteger(value) || (value as number) < 0) {
    return `${label} must be a whole number, 0 or more`;
  }
  return null;
}

function checkCategory(value: unknown): string | null {
  return categories.includes(value as Category) ? null : "Please choose a category";
}

menuRouter.get("/", async (_req, res) => {
  const items = await prisma.menuItem.findMany({
    orderBy: [{ category: "asc" }, { name: "asc" }],
  });
  res.json(items);
});

menuRouter.post("/", requireRole("ADMIN"), async (req, res) => {
  const { name, description, category, price, stock = 0, lowStockAt = 5 } = req.body ?? {};
  const cleanName = String(name ?? "").trim();

  const error =
    (cleanName ? null : "Please enter a name") ??
    checkCategory(category) ??
    checkPrice(price) ??
    checkWholeNumber(stock, "Stock") ??
    checkWholeNumber(lowStockAt, "Low-stock level");
  if (error) {
    res.status(400).json({ error });
    return;
  }

  const existing = await prisma.menuItem.findUnique({ where: { name: cleanName } });
  if (existing) {
    res.status(409).json({ error: `"${cleanName}" is already on the menu` });
    return;
  }

  const item = await prisma.menuItem.create({
    data: {
      name: cleanName,
      description: description ? String(description).trim() : null,
      category,
      price: String(price), // Prisma turns this text into an exact Decimal
      stock,
      lowStockAt,
    },
  });
  broadcast("menu");
  res.status(201).json(item);
});

// Edit any of: price, stock, lowStockAt, isAvailable, description, category.
menuRouter.patch("/:id", requireRole("ADMIN"), async (req, res) => {
  const id = readId(req.params.id, "Menu item");
  const { price, stock, lowStockAt, isAvailable, description, category } = req.body ?? {};

  const error =
    (price !== undefined ? checkPrice(price) : null) ??
    (stock !== undefined ? checkWholeNumber(stock, "Stock") : null) ??
    (lowStockAt !== undefined ? checkWholeNumber(lowStockAt, "Low-stock level") : null) ??
    (category !== undefined ? checkCategory(category) : null) ??
    (isAvailable !== undefined && typeof isAvailable !== "boolean"
      ? "'isAvailable' must be true or false"
      : null);
  if (error) {
    res.status(400).json({ error });
    return;
  }

  const existing = await prisma.menuItem.findUnique({ where: { id } });
  if (!existing) {
    res.status(404).json({ error: "Menu item not found" });
    return;
  }

  const item = await prisma.menuItem.update({
    where: { id },
    data: {
      price: price !== undefined ? String(price) : undefined,
      stock,
      lowStockAt,
      isAvailable,
      category,
      description: description !== undefined ? String(description).trim() || null : undefined,
    },
  });
  broadcast("menu");
  res.json(item);
});

// Add portions. "increment" happens inside the database, so two restocks
// at the same moment can't overwrite each other.
menuRouter.post("/:id/restock", requireRole("ADMIN"), async (req, res) => {
  const id = readId(req.params.id, "Menu item");
  const amount = req.body?.amount;

  if (!Number.isInteger(amount) || amount <= 0) {
    res.status(400).json({ error: "Restock amount must be a whole number above 0" });
    return;
  }

  const existing = await prisma.menuItem.findUnique({ where: { id } });
  if (!existing) {
    res.status(404).json({ error: "Menu item not found" });
    return;
  }

  const item = await prisma.menuItem.update({
    where: { id },
    data: { stock: { increment: amount } },
  });
  broadcast("menu");
  res.json(item);
});
