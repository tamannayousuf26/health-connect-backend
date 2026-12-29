import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // migrations do not work through the pooled url (port 6543),
    // so the prisma cli uses the direct one. The app uses DATABASE_URL (src/db.js).
    url: process.env["DIRECT_URL"] || process.env["DATABASE_URL"],
  },
});
