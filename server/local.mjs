/**
 * The same server on your own computer, with a real Postgres that lives in the folder server/.data.
 * Start it with `npm run server`. It needs no account and no internet.
 */
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { createServer as createVite } from 'vite';
import { applyMigrations } from './migrations.mjs';

const port = Number(process.env.PORT ?? 8787);
const db = new PGlite(process.env.DATA ?? fileURLToPath(new URL('.data', import.meta.url)));
await applyMigrations({ run: (text) => db.exec(text), rows: async (text) => (await db.query(text)).rows });

const vite = await createVite({ configFile: false, server: { middlewareMode: true, watch: null, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true } });
const { handle } = await vite.ssrLoadModule('/server/api.ts');

const services = {
  db: (...queries) => db.transaction(async (tx) => {
    const answers = [];
    for (const [text, values] of queries) answers.push((await tx.query(text, values)).rows);
    return answers;
  }),
  allow: async () => true,
};

createServer(async (incoming, outgoing) => {
  const parts = [];
  for await (const part of incoming) parts.push(part);
  const body = parts.length > 0 ? Buffer.concat(parts) : undefined;
  const response = await handle(new Request(`http://localhost:${port}${incoming.url}`, { method: incoming.method, headers: Object.entries(incoming.headers).map(([name, value]) => [name, String(value)]), body }), services);
  outgoing.writeHead(response.status, Object.fromEntries(response.headers));
  outgoing.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, '127.0.0.1', () => console.log(`TypeShoot server on http://localhost:${port}`));
