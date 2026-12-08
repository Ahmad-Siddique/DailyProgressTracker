/**
 * Push supabase/migrations to cloud Postgres (no Supabase CLI login required).
 * Requires SUPABASE_DB_PASSWORD in .env.local (Dashboard → Project Settings → Database).
 * For IPv6-only direct hosts, set SUPABASE_DB_HOST/USER to the IPv4 session pooler.
 * Pooler connections use Supabase's public CA, downloaded and cached automatically.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import pg, { type ClientConfig } from "pg";
import "../tests/load-env";

const SUPABASE_CA_URL =
  "https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt";

function projectRefFromUrl(url: string): string {
  const host = new URL(url).hostname;
  const ref = host.split(".")[0];
  if (!ref || ref === "localhost") throw new Error("Invalid SUPABASE_URL for cloud push");
  return ref;
}

/** Supabase's pooler uses a private root CA; cache the public certificate. */
async function sslCa(host: string): Promise<string | null> {
  const explicit = process.env.SUPABASE_DB_CA?.trim();
  if (explicit) return fs.readFileSync(path.resolve(explicit), "utf8");
  if (!host.endsWith(".pooler.supabase.com")) return null;

  const cached = path.join(os.tmpdir(), "dayboard-supabase-prod-ca-2021.crt");
  if (fs.existsSync(cached)) return fs.readFileSync(cached, "utf8");

  console.log("fetching Supabase CA…");
  const response = await fetch(SUPABASE_CA_URL);
  if (!response.ok) {
    throw new Error(
      `Could not download Supabase CA (${response.status}); set SUPABASE_DB_CA.`,
    );
  }
  const pem = await response.text();
  if (!pem.includes("BEGIN CERTIFICATE")) {
    throw new Error("Supabase CA download was not a PEM certificate; set SUPABASE_DB_CA.");
  }
  fs.writeFileSync(cached, pem);
  return pem;
}

async function dbConfig(): Promise<ClientConfig> {
  const explicit = process.env.SUPABASE_DB_URL?.trim();
  if (explicit && !/password|paste/i.test(explicit)) {
    const ca = await sslCa(new URL(explicit).hostname);
    return ca
      ? { connectionString: explicit, ssl: { ca, rejectUnauthorized: true } }
      : { connectionString: explicit };
  }

  const password =
    process.env.SUPABASE_DB_PASSWORD?.trim() ||
    process.env.SUPABASE_DATABASE_PASS?.trim();
  if (!password) {
    throw new Error(
      "Set SUPABASE_DB_PASSWORD in .env.local (Dashboard → Settings → Database → password).",
    );
  }

  const base =
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
  if (!base) throw new Error("NEXT_PUBLIC_SUPABASE_URL is required");
  const ref = projectRefFromUrl(base);

  const host =
    process.env.SUPABASE_DB_HOST?.trim() ?? `db.${ref}.supabase.co`;
  const port = Number(process.env.SUPABASE_DB_PORT ?? "5432");
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error("SUPABASE_DB_PORT must be a positive integer");
  }
  const user = process.env.SUPABASE_DB_USER?.trim() ?? "postgres";
  const ca = await sslCa(host);

  return {
    host,
    port,
    user,
    password,
    database: "postgres",
    ssl: ca ? { ca, rejectUnauthorized: true } : true,
  };
}

function migrationFiles(): string[] {
  const dir = path.join(process.cwd(), "supabase", "migrations");
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => path.join(dir, f));
}

async function ensureHistory(client: pg.Client): Promise<void> {
  await client.query("create schema if not exists supabase_migrations");
  await client.query(`
    create table if not exists supabase_migrations.schema_migrations (
      version text primary key,
      statements text[],
      name text
    )
  `);
}

async function appliedVersions(client: pg.Client): Promise<Set<string>> {
  const res = await client.query<{ version: string }>(
    "select version from supabase_migrations.schema_migrations",
  );
  return new Set(res.rows.map((r) => r.version));
}

async function main(): Promise<void> {
  const client = new pg.Client(await dbConfig());
  await client.connect();
  try {
    await ensureHistory(client);
    const done = await appliedVersions(client);
    const files = migrationFiles();

    for (const file of files) {
      const version = path.basename(file, ".sql");
      if (done.has(version)) {
        console.log(`skip ${version}`);
        continue;
      }
      const sql = fs.readFileSync(file, "utf8");
      console.log(`apply ${version}…`);
      await client.query("begin");
      try {
        await client.query(sql);
        await client.query(
          `insert into supabase_migrations.schema_migrations (version, statements, name) values ($1, $2, $3)`,
          [version, [], path.basename(file)],
        );
        await client.query("commit");
        console.log(`ok ${version}`);
      } catch (e) {
        await client.query("rollback");
        throw e;
      }
    }

    const { rows } = await client.query<{ reg: string }>(
      `select to_regclass('public.app_singleton')::text as reg`,
    );
    if (!rows[0]?.reg) throw new Error("app_singleton missing after push");
    console.log("\ndb-push-cloud: all migrations applied.");
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
