// After a day is closed, no new orders or payments are allowed until the next day starts.
// Otherwise money taken after closing would make the closed totals wrong.
import type { Prisma } from "./generated/prisma/client.js";
import { HttpError } from "./httpError.js";

// Each closed day stores its own start and end time (fromTime, toTime), so we can
// check "is now inside a closed day?" without knowing the restaurant's time zone.
export async function assertDayOpen(db: Prisma.TransactionClient, now = new Date()) {
  const closed = await db.dayClose.findFirst({
    where: { fromTime: { lte: now }, toTime: { gt: now } },
  });
  if (closed) {
    throw new HttpError(409, `Today (${closed.day}) is already closed. No new orders or payments until tomorrow.`);
  }
}
