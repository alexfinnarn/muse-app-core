// Apply the drizzle/*.sql migrations to a local LibSQL database.
//
// Statements are split on "--> statement-breakpoint" and each file is
// applied in one write batch, tracked in a __local_migrations table so
// re-running is a no-op. Shared by the local server and the CI
// round-trip check.
import type { Client } from "@libsql/client";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export async function applyMigrations(
  client: Client,
  migrationsDir: string,
  log: (message: string) => void = () => {},
) {
  await client.execute(
    "CREATE TABLE IF NOT EXISTS __local_migrations (name TEXT PRIMARY KEY)",
  );
  const appliedRows = await client.execute(
    "SELECT name FROM __local_migrations",
  );
  const applied = new Set(appliedRows.rows.map((r) => String(r.name)));
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    if (applied.has(file)) continue;
    const sqlText = readFileSync(join(migrationsDir, file), "utf8");
    const statements = sqlText
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    await client.batch(
      [
        ...statements.map((statement) => ({ sql: statement, args: [] })),
        {
          sql: "INSERT INTO __local_migrations (name) VALUES (?)",
          args: [file],
        },
      ],
      "write",
    );
    log(`applied migration ${file}`);
  }
}
