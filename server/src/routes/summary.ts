import { Router } from "express";
import type { Request } from "express";
import { requireAuth, requireRole } from "../auth.js";
import { prisma } from "../db.js";
import type { Prisma } from "../generated/prisma/client.js";
import { HttpError } from "../httpError.js";
import { centsOf, fromCents, toCents } from "../money.js";

// End-of-day summary and closing the day.
export const summaryRouter = Router();

summaryRouter.use(requireAuth, requireRole("CASHIER"));

const HOUR_MS = 60 * 60 * 1000;

// The browser sends its local day: ?day=2026-12-26&from=<start, UTC>&to=<end, UTC>.
// (The server may run in another timezone, so it can't work out "today" itself.)
function readDay(source: Record<string, unknown>) {
  const day = String(source.day ?? "");
  const from = new Date(String(source.from));
  const to = new Date(String(source.to));
  const hours = (to.getTime() - from.getTime()) / HOUR_MS;
  // The shape check alone lets "2026-13-99" through, so also check it's a real calendar date.
  // (e.g. "2026-02-30" becomes 2 March, and "2026-13-01" is not a date at all).
  const date = new Date(`${day}T00:00:00Z`);
  const realDate =
    /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day);
  if (!realDate || Number.isNaN(hours) || hours < 23 || hours > 25) {
    throw new HttpError(400, "Please choose a valid day");
  }
  return { day, from, to };
}

// Orders from this day that still need work: in the kitchen, served but unpaid,
// or cancelled-but-charged and unpaid. The day can't be closed while any exist.
function stillOpen(from: Date, to: Date): Prisma.OrderWhereInput {
  return {
    createdAt: { gte: from, lt: to },
    paymentId: null,
    OR: [
      { status: { in: ["SENT", "COOKING", "READY", "SERVED"] } },
      { status: "CANCELLED", chargeable: true },
    ],
  };
}

async function buildSummary(db: Prisma.TransactionClient, from: Date, to: Date) {
  const [payments, orders, openOrders, menu] = await Promise.all([
    db.payment.findMany({
      where: { createdAt: { gte: from, lt: to } },
      include: {
        takenBy: { select: { name: true, email: true } },
        orders: { include: { items: { include: { menuItem: { select: { name: true } } } } } },
      },
    }),
    db.order.findMany({ where: { createdAt: { gte: from, lt: to } }, select: { status: true, chargeable: true } }),
    db.order.count({ where: stillOpen(from, to) }),
    db.menuItem.findMany({ where: { isAvailable: true }, orderBy: { stock: "asc" } }),
  ]);

  // Everything below is added up in cents.
  let sales = 0;
  let cash = 0;
  let card = 0;
  const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, sales: 0 }));
  const items = new Map<string, { name: string; quantity: number; sales: number }>();
  const cashiers = new Map<string, { name: string; bills: number; sales: number }>();

  for (const payment of payments) {
    const total = centsOf(payment.total);
    sales += total;
    if (payment.method === "CASH") cash += total;
    else card += total;

    // Hours counted from the start of the local day = the local hour (0-23).
    const hour = Math.floor((payment.createdAt.getTime() - from.getTime()) / HOUR_MS);
    if (byHour[hour]) byHour[hour].sales += total;

    const who = payment.takenBy.name ?? payment.takenBy.email;
    const cashier = cashiers.get(who) ?? { name: who, bills: 0, sales: 0 };
    cashier.bills += 1;
    cashier.sales += total;
    cashiers.set(who, cashier);

    for (const order of payment.orders) {
      for (const line of order.items) {
        const item = items.get(line.menuItem.name) ?? { name: line.menuItem.name, quantity: 0, sales: 0 };
        item.quantity += line.quantity;
        item.sales += centsOf(line.priceAtOrder) * line.quantity;
        items.set(line.menuItem.name, item);
      }
    }
  }

  const toRupees = (cents: number) => cents / 100; // charts need plain numbers
  return {
    totals: {
      sales: fromCents(sales),
      bills: payments.length,
      averageBill: fromCents(payments.length ? Math.round(sales / payments.length) : 0),
      cash: fromCents(cash),
      card: fromCents(card),
      orders: orders.length,
      cancelledCharged: orders.filter((o) => o.status === "CANCELLED" && o.chargeable).length,
      cancelledFree: orders.filter((o) => o.status === "CANCELLED" && !o.chargeable).length,
    },
    cashCents: cash,
    salesCents: sales,
    byHour: byHour.map((h) => ({ hour: h.hour, sales: toRupees(h.sales) })),
    topItems: [...items.values()]
      .sort((a, b) => b.quantity - a.quantity || b.sales - a.sales)
      .slice(0, 8)
      .map((i) => ({ ...i, sales: toRupees(i.sales) })),
    byCashier: [...cashiers.values()]
      .sort((a, b) => b.sales - a.sales)
      .map((c) => ({ ...c, sales: fromCents(c.sales) })),
    lowStock: menu.filter((m) => m.stock <= m.lowStockAt).map((m) => ({ name: m.name, stock: m.stock })),
    openOrders,
  };
}

const closeDetails = { closedBy: { select: { name: true, email: true } } } satisfies Prisma.DayCloseInclude;

// GET /api/summary?day=2026-12-26&from=...&to=...
summaryRouter.get("/", async (req: Request, res) => {
  const { day, from, to } = readDay(req.query);
  const [summary, closed] = await Promise.all([
    buildSummary(prisma, from, to),
    prisma.dayClose.findUnique({ where: { day }, include: closeDetails }),
  ]);
  const { cashCents: _cash, salesCents: _sales, ...publicSummary } = summary;
  res.json({ day, ...publicSummary, closed });
});

// Close the day. Body: { day, from, to, cashCounted: "12500" }
summaryRouter.post("/close", async (req, res) => {
  const { day, from, to } = readDay(req.body ?? {});
  const counted = toCents(req.body?.cashCounted);
  if (counted === null) throw new HttpError(400, "Enter the cash you counted in the drawer, e.g. 12500");

  const closed = await prisma.$transaction(
    async (tx) => {
      if (await tx.dayClose.findUnique({ where: { day } })) throw new HttpError(409, "This day is already closed");

      const summary = await buildSummary(tx, from, to);
      if (summary.openOrders > 0) {
        throw new HttpError(409, `${summary.openOrders} order(s) from this day are still open or unpaid. Finish them first.`);
      }

      return tx.dayClose.create({
        data: {
          day,
          fromTime: from,
          toTime: to,
          totalSales: fromCents(summary.salesCents),
          billCount: summary.totals.bills,
          cashExpected: fromCents(summary.cashCents),
          cashCounted: fromCents(counted),
          difference: fromCents(counted - summary.cashCents),
          closedById: req.staff!.id,
        },
        include: closeDetails,
      });
    },
    { maxWait: 10_000, timeout: 15_000 },
  ).catch((error: unknown) => {
    // Two people closing at the same moment: the unique "day" column stops the second one.
    if ((error as { code?: string }).code === "P2002") throw new HttpError(409, "This day is already closed");
    throw error;
  });

  res.status(201).json(closed);
});

// Reopen a day that was closed by mistake (admins only). Body: { day: "2026-12-26" }
// This removes the close record, so orders and payments are allowed again
// and the day can be closed again later with a fresh cash count.
summaryRouter.post("/reopen", requireRole("ADMIN"), async (req, res) => {
  const day = String(req.body?.day ?? "");
  const deleted = await prisma.dayClose.deleteMany({ where: { day } });
  if (deleted.count === 0) throw new HttpError(404, "This day is not closed");
  res.json({ ok: true, day });
});
