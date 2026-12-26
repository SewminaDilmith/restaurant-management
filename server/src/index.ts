import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prisma } from "./db.js";

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json());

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

// In production, the server also serves the built React app.
// (In development, Vite serves the React app on its own port instead.)
if (process.env.NODE_ENV === "production") {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const clientDist = path.resolve(currentDir, "../../client/dist");

  app.use(express.static(clientDist));

  // Any non-API URL returns index.html, so React can handle the page.
  app.get("/{*splat}", (_req, res) => {
    res.sendFile(path.join(clientDist, "index.html"));
  });
}

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
