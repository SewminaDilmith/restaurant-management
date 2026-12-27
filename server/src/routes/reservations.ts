import { Router } from "express";
import { requireAuth, requireRole } from "../auth.js";
import { busyWithGuests, findClash, lockTable } from "../booking.js";
import { prisma } from "../db.js";
import { HttpError, readId } from "../httpError.js";

export const reservationsRouter = Router();

reservationsRouter.use(requireAuth, requireRole("CASHIER"));

const DURATION_MIN = 90;

// Bookings between two times. The browser sends the start and end of the
// day in its own time zone, so "today" means today in Sri Lanka.
// Example: GET /api/reservations?from=2026-12-25T18:30:00.000Z&to=2026-12-26T18:30:00.000Z
reservationsRouter.get("/", async (req, res) => {
  const from = new Date(String(req.query.from));
  const to = new Date(String(req.query.to));
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    res.status(400).json({ error: "Please give valid 'from' and 'to' times" });
    return;
  }

  const reservations = await prisma.reservation.findMany({
    where: { startsAt: { gte: from, lt: to } },
    orderBy: { startsAt: "asc" },
    include: { table: { select: { number: true, seats: true } } },
  });
  res.json(reservations);
});

reservationsRouter.post("/", async (req, res) => {
  const { tableId, customerName, phone, partySize, startsAt } = req.body ?? {};
  const name = String(customerName ?? "").trim();
  const cleanPhone = String(phone ?? "").trim();
  const start = new Date(String(startsAt));

  // Phone: 7-15 digits, spaces, dashes and a leading + are allowed.
  const digits = cleanPhone.replace(/[\s-]/g, "");
  const error =
    (name ? null : "Please enter the customer's name") ??
    (/^\+?\d{7,15}$/.test(digits) ? null : "Please enter a valid phone number") ??
    (Number.isInteger(partySize) && partySize >= 1 && partySize <= 30
      ? null
      : "Party size must be between 1 and 30") ??
    (Number.isNaN(start.getTime()) ? "Please choose a date and time" : null) ??
    (start.getTime() < Date.now() - 5 * 60 * 1000 ? "That time is in the past" : null) ??
    (Number.isInteger(tableId) ? null : "Please choose a table");
  if (error) {
    res.status(400).json({ error });
    return;
  }

  const end = new Date(start.getTime() + DURATION_MIN * 60 * 1000);

  // Check and book in ONE transaction, with the table row locked,
  // so nobody can grab the same slot in between.
  const reservation = await prisma.$transaction(async (tx) => {
    await lockTable(tx, tableId);
    const table = await tx.restaurantTable.findUnique({ where: { id: tableId } });
    if (!table || !table.isActive) throw new HttpError(404, "Table not found");
    if (partySize > table.seats) {
      throw new HttpError(400, `Table ${table.number} only has ${table.seats} seats`);
    }
    if (busyWithGuests(table, start)) {
      throw new HttpError(409, `Table ${table.number} has guests now. Book it for later, or choose another table.`);
    }

    const clash = await findClash(tx, tableId, start, end);
    if (clash) {
      throw new HttpError(409, `Table ${table.number} is already booked at that time`);
    }

    return tx.reservation.create({
      data: { tableId, customerName: name, phone: cleanPhone, partySize, startsAt: start, durationMin: DURATION_MIN },
      include: { table: { select: { number: true, seats: true } } },
    });
  });

  res.status(201).json(reservation);
});

// Guest arrived: mark the booking as seated and the table as occupied.
reservationsRouter.post("/:id/seat", async (req, res) => {
  const id = readId(req.params.id, "Reservation");
  const reservation = await prisma.reservation.findUnique({ where: { id } });
  if (!reservation) {
    res.status(404).json({ error: "Reservation not found" });
    return;
  }

  const seated = await prisma.$transaction(async (tx) => {
    await lockTable(tx, reservation.tableId);
    const current = await tx.reservation.findUnique({ where: { id } });
    if (current?.status !== "BOOKED") throw new HttpError(409, "This booking is not waiting any more");

    const table = await tx.restaurantTable.findUnique({ where: { id: reservation.tableId } });
    if (table?.isOccupied) {
      throw new HttpError(409, `Table ${table.number} is still occupied. Set it free first.`);
    }

    await tx.restaurantTable.update({ where: { id: reservation.tableId }, data: { isOccupied: true } });
    return tx.reservation.update({ where: { id }, data: { status: "SEATED" } });
  });

  res.json(seated);
});

// Cancel or mark as no-show. Only bookings that are still waiting can change.
for (const [path, status] of [
  ["cancel", "CANCELLED"],
  ["no-show", "NO_SHOW"],
] as const) {
  reservationsRouter.post(`/:id/${path}`, async (req, res) => {
    const id = readId(req.params.id, "Reservation");
    const reservation = await prisma.reservation.findUnique({ where: { id } });
    if (!reservation) {
      res.status(404).json({ error: "Reservation not found" });
      return;
    }
    if (reservation.status !== "BOOKED") {
      res.status(409).json({ error: "Only waiting bookings can be changed" });
      return;
    }
    res.json(await prisma.reservation.update({ where: { id }, data: { status } }));
  });
}
