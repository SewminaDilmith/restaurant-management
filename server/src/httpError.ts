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
