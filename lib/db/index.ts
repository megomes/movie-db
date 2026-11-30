import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

// Banco no Supabase (role backlog_app, com search_path no schema `backlog`), pelo pooler em
// modo transação. Antes era o driver HTTP do Neon. O pool só conecta na primeira consulta.
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 30_000,
  // O pooler do Supabase usa um certificado próprio; a conexão continua criptografada.
  ssl: { rejectUnauthorized: false },
});

export const db = drizzle(pool, { schema });
export * from "./schema";
