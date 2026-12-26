import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Prisma commands run from the server folder, so the root .env is one level up.
// On Railway there is no .env file: variables are set in the Railway dashboard.
if (existsSync("../.env")) {
  process.loadEnvFile("../.env");
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
