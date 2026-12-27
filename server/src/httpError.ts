// Throw this to stop a request with a status code and a message for the user,
// e.g. throw new HttpError(409, "Table 3 is already occupied").
// The error handler in index.ts turns it into a JSON response.
// Thrown inside prisma.$transaction, it also undoes (rolls back) the transaction.
export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Reads an id from the URL, e.g. "/api/tables/3/seat" -> 3.
// Anything that isn't a whole number ("abc", "1.5") can't match a row, so answer 404
// instead of passing NaN to Prisma (which would crash the request with a 500).
export function readId(value: unknown, what: string): number {
  const text = String(value);
  const id = Number(text);
  // 2147483647 is the biggest id a Postgres "Int" column can hold.
  if (!/^\d+$/.test(text) || id > 2_147_483_647) throw new HttpError(404, `${what} not found`);
  return id;
}
