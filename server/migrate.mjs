/** Creates or updates the tables of the online database: `npm run migrate`. Reads its address from the file .env. */
import { Client } from '@neondatabase/serverless';
import { applyMigrations } from './migrations.mjs';

try {
  process.loadEnvFile();
} catch {
  // Without the file, the address can also come from the environment.
}
const address = process.env.DATABASE_URL;
if (!address) {
  console.error('DATABASE_URL is missing. Put it into the file .env first.');
  process.exit(1);
}
// Changing tables needs a direct connection, not the shared one the server uses.
const client = new Client(address.replace('-pooler.', '.'));
await client.connect();
try {
  const fresh = await applyMigrations({ run: (text) => client.query(text), rows: async (text) => (await client.query(text)).rows });
  console.log(fresh.length > 0 ? `Done: ${fresh.join(', ')}` : 'The database is already up to date.');
} finally {
  await client.end();
}
