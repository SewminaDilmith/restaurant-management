import { Router } from "express";
import { requireAuth, requireRole } from "../auth.js";
import { busyWithGuests, findClash, lockTable, tableStatus, upcomingBooking } from "../booking.js";
import { prisma } from "../db.js";
import { HttpError, readId } from "../httpError.js";

export const tablesRouter = Router();

// Cashiers (and admins) manage tables. Kitchen staff don't need this.
tablesRouter.use(requireAuth, requireRole("CASHIER"));

// All active tables with their worked-out status.
tablesRouter.get("/", async (_req, res) => {
  const now = new Date();
  const tables = await prisma.restaurantTable.findMany({
    orderBy: { number: "asc" },
    include: {
      // Only today's-ish bookings matter for the status.
      reservations: {
        where: {
          status: "BOOKED",
          startsAt: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
        },
      },
    },
  });

  res.json(
    tables.map(({ reservations, ...table }) => ({
      ...table,
      status: tableStatus(table, reservations, now),
      upcoming: upcomingBooking(reservations, now) ?? null,
    })),
  );
});

// Tables that fit a party and are free for the whole booking time.
// Example: GET /api/tables/available?startsAt=2026-12-26T14:00:00.000Z&partySize=4
tablesRouter.get("/available", async (req, res) => {
  const start = new Date(String(req.query.startsAt));
  const partySize = Number(req.query.partySize);
  const durationMin = 90;

  if (Number.isNaN(start.getTime()) || !Number.isInteger(partySize) || partySize < 1) {
    res.status(400).json({ error: "Please give a valid time and party size" });
    return;
  }

  const end = new Date(start.getTime() + durationMin * 60 * 1000);
  const tables = await prisma.restaurantTable.findMany({
    where: { isActive: true, seats: { gte: partySize } },
    orderBy: [{ seats: "asc" }, { number: "asc" }], // smallest table that fits comes first
  });

  const free = [];
  for (const table of tables) {
    // Reading without a lock is fine here: the real check happens again when booking.
    if (busyWithGuests(table, start)) continue;
    if (!(await findClash(prisma, table.id, start, end))) free.push(table);
  }
  res.json(free);
});

// Seat a walk-in guest.
tablesRouter.post("/:id/seat", async (req, res) => {
  const id = readId(req.params.id, "Table");

  const table = await prisma.$transaction(async (tx) => {
    await lockTable(tx, id);
    const table = await tx.restaurantTable.findUnique({ where: { id } });
    if (!table || !table.isActive) throw new HttpError(404, "Table not found");
    if (table.isOccupied) throw new HttpError(409, `Table ${table.number} is already occupied`);

    const bookings = await tx.reservation.findMany({ where: { tableId: id, status: "BOOKED" } });
    const soon = upcomingBooking(bookings);
    if (soon) {
      throw new HttpError(409, `Table ${table.number} is reserved for ${soon.customerName} soon`);
    }

    return tx.restaurantTable.update({ where: { id }, data: { isOccupied: true } });
  });

  res.json(table);
});

// Guests left (later, payment will do this automatically).
tablesRouter.post("/:id/free", async (req, res) => {
  const id = readId(req.params.id, "Table");
  const table = await prisma.restaurantTable.findUnique({ where: { id } });
  if (!table) {
    res.status(404).json({ error: "Table not found" });
    return;
  }

  // Don't let a bill disappear: orders still cooking, or served/charged but not paid.
  const open = await prisma.order.count({
    where: {
      tableId: id,
      paymentId: null,
      OR: [
        { status: { in: ["SENT", "COOKING", "READY", "SERVED"] } },
        { status: "CANCELLED", chargeable: true },
      ],
    },
  });
  if (open > 0) {
    res.status(409).json({ error: `Table ${table.number} has open or unpaid orders. Take payment first.` });
    return;
  }

  res.json(await prisma.restaurantTable.update({ where: { id }, data: { isOccupied: false } }));
});

// --- Admin only: add and edit tables ---

tablesRouter.post("/", requireRole("ADMIN"), async (req, res) => {
  const { number, seats } = req.body ?? {};
  if (!Number.isInteger(number) || number < 1 || !Number.isInteger(seats) || seats < 1 || seats > 30) {
    res.status(400).json({ error: "Table number must be 1 or more, and seats between 1 and 30" });
    return;
  }
  const existing = await prisma.restaurantTable.findUnique({ where: { number } });
  if (existing) {
    res.status(409).json({ error: `Table ${number} already exists` });
    return;
  }
  res.status(201).json(await prisma.restaurantTable.create({ data: { number, seats } }));
});

tablesRouter.patch("/:id", requireRole("ADMIN"), async (req, res) => {
  const id = readId(req.params.id, "Table");
  const { seats, isActive } = req.body ?? {};

  if (seats !== undefined && (!Number.isInteger(seats) || seats < 1 || seats > 30)) {
    res.status(400).json({ error: "Seats must be between 1 and 30" });
    return;
  }
  if (isActive !== undefined && typeof isActive !== "boolean") {
    res.status(400).json({ error: "'isActive' must be true or false" });
    return;
  }

  const table = await prisma.restaurantTable.findUnique({ where: { id } });
  if (!table) {
    res.status(404).json({ error: "Table not found" });
    return;
  }

  // Don't switch off a table that has guests or future bookings.
  if (isActive === false) {
    const futureBookings = await prisma.reservation.count({
      where: { tableId: id, status: "BOOKED", startsAt: { gte: new Date() } },
    });
    if (table.isOccupied || futureBookings > 0) {
      res.status(409).json({ error: "Free the table and move its bookings before switching it off" });
      return;
    }
  }

  res.json(await prisma.restaurantTable.update({ where: { id }, data: { seats, isActive } }));
});
