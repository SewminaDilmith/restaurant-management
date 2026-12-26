import cookieParser from "cookie-parser";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureFirstAdmin } from "./auth.js";
import { config } from "./config.js";
import { prisma } from "./db.js";
import { authRouter } from "./routes/auth.js";
import { menuRouter } from "./routes/menu.js";
import { staffRouter } from "./routes/staff.js";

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

// Last stop for unexpected errors: log them, and don't leak details to the browser.
app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(error);
  res.status(500).json({ error: "Something went wrong on the server" });
});

await ensureFirstAdmin();

app.listen(config.port, () => {
  console.log(`Server running on http://localhost:${config.port}`);
});
