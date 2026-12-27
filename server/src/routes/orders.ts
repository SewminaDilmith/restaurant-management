import { Router } from "express";
import type { Request } from "express";
import { requireAuth, requireRole } from "../auth.js";
import { assertDayOpen } from "../closedDay.js";
import { prisma } from "../db.js";
import type { OrderStatus, Prisma, Role } from "../generated/prisma/client.js";
import { HttpError, readId } from "../httpError.js";
import { broadcast } from "../live.js";

export const ordersRouter = Router();

ordersRouter.use(requireAuth);

// What the API sends back for an order: its lines with menu names, table number, who took it.
const orderDetails = {
  items: { include: { menuItem: { select: { name: true } } }, orderBy: { id: "asc" } },
  table: { select: { number: true } },
  createdBy: { select: { name: true, email: true } },
} satisfies Prisma.OrderInclude;

// The allowed status moves, and who may make each one (admins always can).
// Cancelling has its own route below because it has extra rules.
const MOVES: { from: OrderStatus; to: OrderStatus; roles: Role[] }[] = [
  { from: "SENT", to: "COOKING", roles: ["KITCHEN"] },
  { from: "COOKING", to: "READY", roles: ["KITCHEN"] },
  { from: "READY", to: "SERVED", roles: ["CASHIER"] },
];

// Busy items (the last portions of a popular dish) make orders queue for the row lock.
// Prisma's default limit is 5 s; give queued orders more time to wait and finish.
const TRANSACTION_LIMITS = { maxWait: 10_000, timeout: 15_000 };

function canAct(req: Request, roles: Role[]) {
  const role = req.staff!.role;
  return role === "ADMIN" || roles.includes(role);
}

// List orders. Filters (all optional):
//   ?status=SENT,COOKING   ?tableId=3   ?from=2026-12-26T00:00:00Z (created at or after)
ordersRouter.get("/", requireRole("CASHIER", "KITCHEN"), async (req, res) => {
  const statuses = req.query.status ? String(req.query.status).split(",") : undefined;
  const tableId = req.query.tableId ? Number(req.query.tableId) : undefined;
  const from = req.query.from ? new Date(String(req.query.from)) : undefined;

  const orders = await prisma.order.findMany({
    where: {
      status: statuses ? { in: statuses as OrderStatus[] } : undefined,
      tableId,
      createdAt: from && !Number.isNaN(from.getTime()) ? { gte: from } : undefined,
    },
    include: orderDetails,
    orderBy: { createdAt: "asc" }, // oldest first: the kitchen cooks in order
  });
  res.json(orders);
});

// Create an order and send it to the kitchen.
// Body: { tableId: 3 or null (takeaway), items: [{ menuItemId, quantity, note? }] }
ordersRouter.post("/", requireRole("CASHIER"), async (req, res) => {
  const { tableId = null, items } = req.body ?? {};

  if (tableId !== null && !Number.isInteger(tableId)) throw new HttpError(400, "Unknown table");
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, "The order is empty");
  for (const line of items) {
    if (!Number.isInteger(line?.menuItemId)) throw new HttpError(400, "Unknown menu item");
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 50) {
      throw new HttpError(400, "Quantity must be between 1 and 50");
    }
    if (line.note !== undefined && (typeof line.note !== "string" || line.note.length > 200)) {
      throw new HttpError(400, "Notes can be up to 200 characters");
    }
  }

  const order = await prisma.$transaction(async (tx) => {
    await assertDayOpen(tx);
    if (tableId !== null) {
      const table = await tx.restaurantTable.findUnique({ where: { id: tableId } });
      if (!table || !table.isActive) throw new HttpError(404, "Table not found");
      if (!table.isOccupied) throw new HttpError(409, `Seat the guests at table ${table.number} first`);
    }

    const lines = [];
    for (const line of items) {
      // Check AND reduce stock in one database step: "take 2 only if there are at least 2".
      // If two cashiers sell the last portion at the same time, only one update matches.
      // updateManyAndReturn also gives back the updated row (we need its price),
      // so this is ONE trip to the database while the row is locked.
      const [item] = await tx.menuItem.updateManyAndReturn({
        where: { id: line.menuItemId, isAvailable: true, stock: { gte: line.quantity } },
        data: { stock: { decrement: line.quantity } },
      });

      if (!item) {
        // Nothing matched: explain why. Throwing undoes every stock change made so far in this order.
        const current = await tx.menuItem.findUnique({ where: { id: line.menuItemId } });
        if (!current) throw new HttpError(404, "Menu item not found");
        if (!current.isAvailable) throw new HttpError(409, `${current.name} is switched off`);
        throw new HttpError(
          409,
          current.stock === 0 ? `${current.name} is sold out` : `Only ${current.stock} ${current.name} left`,
        );
      }

      lines.push({
        menuItemId: line.menuItemId,
        quantity: line.quantity,
        priceAtOrder: item.price,
        note: line.note?.trim() || null,
      });
    }

    return tx.order.create({
      data: { tableId, createdById: req.staff!.id, items: { create: lines } },
      include: orderDetails,
    });
  }, TRANSACTION_LIMITS);

  broadcast("orders");
  broadcast("menu"); // stock went down
  res.status(201).json(order);
});

// Move an order along: { status: "COOKING" | "READY" | "SERVED" }
ordersRouter.post("/:id/status", async (req, res) => {
  const id = readId(req.params.id, "Order");
  const to = req.body?.status;

  const order = await prisma.order.findUnique({ where: { id } });
  if (!order) throw new HttpError(404, "Order not found");

  const move = MOVES.find((m) => m.from === order.status && m.to === to);
  if (!move) throw new HttpError(409, `Can't change an order from ${order.status} to ${to}`);
  if (!canAct(req, move.roles)) throw new HttpError(403, "You don't have permission for this");

  // "Only if it's still in the old status": if someone else changed it a moment ago,
  // nothing is updated and we tell the user to refresh, instead of overwriting their change.
  const updated = await prisma.order.updateMany({ where: { id, status: move.from }, data: { status: move.to } });
  if (updated.count === 0) throw new HttpError(409, "This order was just changed by someone else. Refresh.");

  broadcast("orders");
  res.json(await prisma.order.findUnique({ where: { id }, include: orderDetails }));
});

// Cancel. Before cooking: stock goes back, not charged.
// After cooking started: reason required, stock NOT returned, still charged.
ordersRouter.post("/:id/cancel", requireRole("CASHIER"), async (req, res) => {
  const id = readId(req.params.id, "Order");
  const reason = String(req.body?.reason ?? "").trim();

  const cancelled = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id }, include: { items: true } });
    if (!order) throw new HttpError(404, "Order not found");

    const cancelInfo = { status: "CANCELLED" as const, cancelledAt: new Date(), cancelledById: req.staff!.id, cancelReason: reason || null };

    if (order.status === "SENT") {
      const updated = await tx.order.updateMany({
        where: { id, status: "SENT" },
        data: { ...cancelInfo, chargeable: false },
      });
      if (updated.count === 0) throw new HttpError(409, "The kitchen just started this order. Refresh.");
      for (const line of order.items) {
        await tx.menuItem.update({ where: { id: line.menuItemId }, data: { stock: { increment: line.quantity } } });
      }
    } else if (order.status === "COOKING" || order.status === "READY") {
      if (reason.length < 3) throw new HttpError(400, "Cooking has started: please give a reason");
      const updated = await tx.order.updateMany({
        where: { id, status: order.status },
        data: cancelInfo, // chargeable stays true: the food was made
      });
      if (updated.count === 0) throw new HttpError(409, "This order was just changed. Refresh.");
    } else {
      throw new HttpError(409, `A ${order.status.toLowerCase()} order can't be cancelled`);
    }

    return tx.order.findUnique({ where: { id }, include: orderDetails });
  }, TRANSACTION_LIMITS);

  broadcast("orders");
  if (!cancelled?.chargeable) broadcast("menu"); // stock was given back
  res.json(cancelled);
});
