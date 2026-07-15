import pg from "pg";

const { Pool } = pg;

let pool = null;

export function getPool() {
  if (pool) {
    return pool;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required.");
  }

  pool = new Pool({
    connectionString,
    ssl: process.env.DATABASE_SSL === "false"
      ? false
      : { rejectUnauthorized: false }
  });

  return pool;
}

export async function initDb() {
  const db = getPool();
  await db.query(`
    CREATE TABLE IF NOT EXISTS corrections (
      id BIGSERIAL PRIMARY KEY,
      original_draft TEXT NOT NULL,
      ai_suggestion TEXT NOT NULL,
      human_correction TEXT NOT NULL,
      language TEXT,
      operator_label TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS corrections_created_at_idx
    ON corrections (created_at DESC);
  `);
}
