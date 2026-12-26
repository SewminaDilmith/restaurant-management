import { Router } from "express";
import { requireAuth, requireRole } from "../auth.js";
import { lockTable } from "../booking.js";
import { prisma } from "../db.js";
import type { Prisma } from "../generated/prisma/client.js";
import { HttpError } from "../httpError.js";
import { broadcast } from "../live.js";

// Payments are only RECORDED here. Cash is counted by the cashier and cards are
// paid on the restaurant's own card machine. No real money passes through this app.
export const paymentsRouter = Router();

paymentsRouter.use(requireAuth, requireRole("CASHIER"));

const TRANSACTION_LIMITS = { maxWait: 10_000, timeout: 15_000 };

// Orders that belong on a bill: served, or cancelled after cooking started (still charged).
const BILLABLE: Prisma.OrderWhereInput = {
  paymentId: null,
  OR: [{ status: "SERVED" }, { status: "CANCELLED", chargeable: true }],
};

// Orders the kitchen or cashier still has to finish before the bill can be closed.
const IN_PROGRESS: Prisma.OrderWhereInput = { status: { in: ["SENT", "COOKING", "READY"] } };

const billDetails = {
  items: { include: { menuItem: { select: { name: true } } }, orderBy: { id: "asc" } },
  table: { select: { number: true } },
} satisfies Prisma.OrderInclude;

type BillOrder = Prisma.OrderGetPayload<{ include: typeof billDetails }>;

// Money is added up in cents (whole numbers), so rounding errors can't happen.
function totalCents(orders: BillOrder[]) {
  let cents = 0;
  for (const order of orders) {
    for (const line of order.items) cents += Math.round(Number(line.priceAtOrder) * 100) * line.quantity;
  }
  return cents;
}

const fromCents = (cents: number) => (cents / 100).toFixed(2);

// "1500" or "1500.50" (or a number) -> cents. Anything else -> null.
function toCents(value: unknown) {
  const text = String(value ?? "").trim();
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(text)) return null;
  return Math.round(Number(text) * 100);
}

// Every bill waiting to be paid: one per table, and one per served takeaway order.
paymentsRouter.get("/bills", async (_req, res) => {
  const [unpaid, busy] = await Promise.all([
    prisma.order.findMany({ where: BILLABLE, include: billDetails, orderBy: { createdAt: "asc" } }),
    prisma.order.groupBy({ by: ["tableId"], where: { ...IN_PROGRESS, tableId: { not: null } }, _count: true }),
  ]);

  const inKitchen = new Map(busy.map((b) => [b.tableId, b._count]));
  const bills: {
    tableId: number | null;
    tableNumber: number | null;
    orderId: number | null;
    orders: BillOrder[];
    total: string;
    inKitchen: number;
  }[] = [];

  for (const order of unpaid) {
    if (order.tableId === null) {
      bills.push({ tableId: null, tableNumber: null, orderId: order.id, orders: [order], total: "", inKitchen: 0 });
      continue;
    }
    let bill = bills.find((b) => b.tableId === order.tableId);
    if (!bill) {
      bill = {
        tableId: order.tableId,
        tableNumber: order.table!.number,
        orderId: null,
        orders: [],
        total: "",
        inKitchen: inKitchen.get(order.tableId) ?? 0,
      };
      bills.push(bill);
    }
    bill.orders.push(order);
  }

  for (const bill of bills) bill.total = fromCents(totalCents(bill.orders));
  res.json(bills);
});

// Take a payment.
// Body: { tableId } for a table, or { orderId } for a takeaway order,
//       plus { method: "CASH" | "CARD", cashGiven: "2000" (cash only) }
paymentsRouter.post("/", async (req, res) => {
  const { tableId, orderId, method, cashGiven } = req.body ?? {};

  if (method !== "CASH" && method !== "CARD") throw new HttpError(400, "Choose cash or card");
  if (Number.isInteger(tableId) === Number.isInteger(orderId)) {
    throw new HttpError(400, "Give either a table or a takeaway order");
  }
  const givenCents = method === "CASH" ? toCents(cashGiven) : null;
  if (method === "CASH" && givenCents === null) throw new HttpError(400, "Enter the cash amount received, e.g. 2000");

  const payment = await prisma.$transaction(async (tx) => {
    let orders: BillOrder[];

    if (Number.isInteger(tableId)) {
      // Lock the table so two cashiers can't pay the same bill at the same moment.
      await lockTable(tx, tableId);
      const waiting = await tx.order.count({ where: { ...IN_PROGRESS, tableId } });
      if (waiting > 0) {
        throw new HttpError(409, `${waiting} order(s) for this table are still in the kitchen. Serve or cancel them first.`);
      }
      orders = await tx.order.findMany({ where: { ...BILLABLE, tableId }, include: billDetails });
    } else {
      orders = await tx.order.findMany({ where: { ...BILLABLE, id: orderId, tableId: null }, include: billDetails });
    }
    if (orders.length === 0) throw new HttpError(409, "Nothing to pay: the bill is empty or was just paid.");

    const total = totalCents(orders);
    if (givenCents !== null && givenCents < total) {
      throw new HttpError(400, `Not enough cash: the bill is Rs. ${fromCents(total)}`);
    }

    const created = await tx.payment.create({
      data: {
        tableId: Number.isInteger(tableId) ? tableId : null,
        method,
        total: fromCents(total),
        cashGiven: givenCents !== null ? fromCents(givenCents) : null,
        change: givenCents !== null ? fromCents(givenCents - total) : null,
        takenById: req.staff!.id,
      },
    });

    // "Only if still unpaid": if another payment got there first, the counts won't
    // match and the whole transaction is undone (including the payment above).
    const ids = orders.map((o) => o.id);
    const served = await tx.order.updateMany({
      where: { id: { in: ids }, paymentId: null, status: "SERVED" },
      data: { status: "PAID", paymentId: created.id },
    });
    const cancelled = await tx.order.updateMany({
      where: { id: { in: ids }, paymentId: null, status: "CANCELLED" },
      data: { paymentId: created.id }, // stays CANCELLED, but now it's settled
    });
    if (served.count + cancelled.count !== ids.length) {
      throw new HttpError(409, "This bill was just paid by someone else. Refresh.");
    }

    // Paying a table's bill means the guests are leaving.
    if (Number.isInteger(tableId)) {
      await tx.restaurantTable.update({ where: { id: tableId }, data: { isOccupied: false } });
    }

    return tx.payment.findUnique({
      where: { id: created.id },
      include: {
        orders: { include: billDetails, orderBy: { id: "asc" } },
        table: { select: { number: true } },
        takenBy: { select: { name: true, email: true } },
      },
    });
  }, TRANSACTION_LIMITS);

  broadcast("orders");
  res.status(201).json(payment);
});
