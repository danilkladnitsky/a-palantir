import postgres from "postgres";
import { readFileSync, readdirSync } from "node:fs";
if (!process.env.TEST_DATABASE_URL)
  throw new Error("TEST_DATABASE_URL is required");
const sql = postgres(process.env.TEST_DATABASE_URL, { ssl: false, max: 1 });
try {
  await sql.unsafe(
    `CREATE SCHEMA IF NOT EXISTS extensions; DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF; IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF; END $$;`,
  );
  for (const f of readdirSync("supabase/migrations")
    .filter((n) => n.endsWith(".sql"))
    .sort())
    await sql.unsafe(readFileSync("supabase/migrations/" + f, "utf8"));
  console.log("Test migrations applied");
} finally {
  await sql.end();
}
