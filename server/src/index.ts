import cookieParser from "cookie-parser";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureFirstAdmin } from "./auth.js";
import { config } from "./config.js";
import { prisma } from "./db.js";
import { HttpError } from "./httpError.js";
import { attachLiveUpdates } from "./live.js";
import { authRouter } from "./routes/auth.js";
import { menuRouter } from "./routes/menu.js";
import { ordersRouter } from "./routes/orders.js";
import { paymentsRouter } from "./routes/payments.js";
import { reservationsRouter } from "./routes/reservations.js";
import { staffRouter } from "./routes/staff.js";
import { summaryRouter } from "./routes/summary.js";
import { tablesRouter } from "./routes/tables.js";

const app = express();

app.use(express.json());
app.use(cookieParser());

// Health check: tells us the server is up and can reach the database.
app.get("/api/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ server: "ok", database: "ok" });
  } catch (error) {
    console.error("Database check failed:", error);
    res.status(503).json({ server: "ok", database: "error" });
  }
});

app.use("/api/auth", authRouter);
app.use("/api/staff", staffRouter);
app.use("/api/menu", menuRouter);
app.use("/api/tables", tablesRouter);
app.use("/api/reservations", reservationsRouter);
app.use("/api/orders", ordersRouter);
app.use("/api/payments", paymentsRouter);
app.use("/api/summary", summaryRouter);

// Unknown API URLs get a JSON 404 instead of the React page.
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found" });
});

// In production, the server also serves the built React app.
// (In development, Vite serves the React app on its own port instead.)
if (config.isProduction) {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const clientDist = path.resolve(currentDir, "../../client/dist");

  app.use(express.static(clientDist));

  // Any non-API URL returns index.html, so React can handle the page.
  app.get("/{*splat}", (_req, res) => {
    res.sendFile(path.join(clientDist, "index.html"));
  });
}

// Last stop for errors. HttpErrors are expected (bad input, conflicts) and their
// message is shown to the user. Anything else is logged, and details stay hidden.
app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  // Errors from express.json() when it can't read the body: broken JSON (400)
  // or a body that is too big (413). They're the client's fault, not a server crash.
  const status = (error as { status?: unknown }).status;
  if (typeof status === "number" && status >= 400 && status < 500) {
    res.status(status).json({ error: status === 413 ? "The request is too large" : "The request body could not be read" });
    return;
  }
  console.error(error);
  res.status(500).json({ error: "Something went wrong on the server" });
});

await ensureFirstAdmin();

const server = app.listen(config.port, () => {
  console.log(`Server running on http://localhost:${config.port}`);
});
attachLiveUpdates(server);
