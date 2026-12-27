// Shared rules for tables and reservations.
import type { Prisma, Reservation, RestaurantTable } from "./generated/prisma/client.js";

const MINUTE = 60 * 1000;

// A table counts as "Reserved" when a booking starts within this many minutes.
export const RESERVED_WINDOW_MIN = 60;

export type TableStatus = "FREE" | "RESERVED" | "OCCUPIED";

export function endsAt(reservation: Pick<Reservation, "startsAt" | "durationMin">) {
  return new Date(reservation.startsAt.getTime() + reservation.durationMin * MINUTE);
}

// Two time ranges overlap if each one starts before the other one ends.
export function overlaps(startA: Date, endA: Date, startB: Date, endB: Date) {
  return startA < endB && startB < endA;
}

// The booking that makes this table "Reserved" right now, if any.
export function upcomingBooking(reservations: Reservation[], now = new Date()) {
  const windowEnd = new Date(now.getTime() + RESERVED_WINDOW_MIN * MINUTE);
  return reservations
    .filter((r) => r.status === "BOOKED" && overlaps(now, windowEnd, r.startsAt, endsAt(r)))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
}

// Works out Free / Reserved / Occupied from the stored facts.
export function tableStatus(table: RestaurantTable, reservations: Reservation[], now = new Date()) {
  if (table.isOccupied) return "OCCUPIED" as TableStatus;
  return (upcomingBooking(reservations, now) ? "RESERVED" : "FREE") as TableStatus;
}

// Guests sitting at a table now are expected to stay this long (same as a booking).
export const SEATED_STAY_MIN = 90;

// True if guests are at this table now and a booking at `start` would arrive before they leave.
export function busyWithGuests(table: RestaurantTable, start: Date, now = new Date()) {
  return table.isOccupied && start.getTime() < now.getTime() + SEATED_STAY_MIN * MINUTE;
}

// Finds an active booking on this table that clashes with [start, end).
// Must be called inside a transaction that has locked the table row (see lockTable).
export async function findClash(
  tx: Prisma.TransactionClient,
  tableId: number,
  start: Date,
  end: Date,
) {
  // Only look at bookings that start up to a day before; no booking is longer than that.
  const candidates = await tx.reservation.findMany({
    where: {
      tableId,
      status: { in: ["BOOKED", "SEATED"] },
      startsAt: { gte: new Date(start.getTime() - 24 * 60 * MINUTE), lt: end },
    },
  });
  return candidates.find((r) => overlaps(start, end, r.startsAt, endsAt(r)));
}

// "SELECT ... FOR UPDATE" locks this table's row until the transaction ends.
// If two cashiers book the same table at the same moment, the second one waits,
// then sees the first booking - so a table can never be double-booked.
export async function lockTable(tx: Prisma.TransactionClient, tableId: number) {
  await tx.$queryRaw`SELECT id FROM "RestaurantTable" WHERE id = ${tableId} FOR UPDATE`;
}
