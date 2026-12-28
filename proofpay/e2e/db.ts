/**
 * Local Postgres for development and the end-to-end run, with no install:
 * PGlite (Postgres compiled to WASM) behind a Postgres wire-protocol server.
 *
 *   npx tsx db.ts [--port 5433] [--dir ./.pgdata]   (omit --dir for in-memory)
 *
 * Backend: DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5433/postgres?connection_limit=1&sslmode=disable"
 */
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const port = Number(arg('port') ?? 5433);
const dir = arg('dir');

const db = await PGlite.create(dir ? { dataDir: dir } : {});
const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 10 });
await server.start();
console.log(`PGlite Postgres listening on 127.0.0.1:${port} (${dir ? `data in ${dir}` : 'in-memory'})`);

const stop = async () => {
  await server.stop();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
