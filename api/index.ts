import type { IncomingMessage, ServerResponse } from "node:http";
import {waitUntil} from "@vercel/functions";
import { createApi } from "../apps/api/server.js";
import { PostgresRepository } from "../apps/api/postgres-repository.js";
if (!process.env.DATABASE_URL || !process.env.ADMIN_SECRET)
  throw new Error("DATABASE_URL and ADMIN_SECRET are required");
const app = createApi({
  repository: new PostgresRepository(process.env.DATABASE_URL),
  cloud: true,
  defer:waitUntil,
  secret: process.env.ADMIN_SECRET,
});
export const config = { maxDuration: 300 };
export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
) {
  const url = new URL(req.url ?? "/", "https://localhost");
  const route = url.searchParams.get("__replay_path");
  if (route !== null) {
    url.searchParams.delete("__replay_path");
    req.url =
      "/api/" +
      route +
      (url.searchParams.size ? "?" + url.searchParams.toString() : "");
  }
  await app.handler(req, res);
}
