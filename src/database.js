import "dotenv/config";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "./generated/prisma/index.js";

export function createPrismaClient(
  databaseUrl = process.env.DATABASE_URL ?? "file:./dev.db",
) {
  const adapter = new PrismaBetterSqlite3({ url: databaseUrl }); // connect sqlite
  return new PrismaClient({ adapter }); // create the prisma client
}
